function renderCareerSankey(container, records, onPick) {
  const root = document.createElement('div');
  root.className = 'cr-sk';
  container.replaceChildren(root);

  const columns = [new Map(), new Map(), new Map()];
  const seen = new Set();
  const edges = [];
  for (const {id, flow} of records) {
    if (id == null || seen.has(id) || !Array.isArray(flow) || flow.length !== 3) continue;
    seen.add(id);
    let previous;
    columns.forEach((column, index) => {
      const name = String(flow[index] ?? '').trim() || '未标注';
      if (!column.has(name)) column.set(name, {name, index, ids: [], incoming: [], outgoing: []});
      const node = column.get(name);
      node.ids.push(id);
      if (previous) {
        let edge = previous.outgoing.find(item => item.to === node);
        if (!edge) {
          edge = {from: previous, to: node, name: `${previous.name} → ${name}`, ids: []};
          previous.outgoing.push(edge);
          node.incoming.push(edge);
          edges.push(edge);
        }
        edge.ids.push(id);
      }
      previous = node;
    });
  }
  const total = seen.size;
  if (!total) {
    root.classList.add('cr-sk-empty');
    root.textContent = '当前筛选下暂无投递记录';
    return () => root.remove();
  }

  const headings = [container.dataset.firstHeading || '投递记录', '最远进展', '当前结果'];
  const stage = name => {
    if (/尚无|未反馈|已投递|待反馈|无后续/.test(name)) return 0;
    if (/初筛|简历|筛选/.test(name)) return 1;
    if (/笔试|测评|测试|考核/.test(name)) return 2;
    if (/面试|面谈/.test(name)) return 3;
    if (/offer|录用|入职/i.test(name)) return 4;
    return 5;
  };
  const tone = (node, i) => {
    if (node.index === 0) return ['blue', 'indigo', 'teal', 'gold', 'violet'][i % 5];
    if (node.index === 1) return ['slate', 'cyan', 'blue', 'violet', 'gold', 'indigo'][stage(node.name)];
    if (/拒|未通过|不通过|淘汰|失败|未录用/.test(node.name)) return 'rose';
    if (/中止|撤|放弃|结束|失效|关闭|终止/.test(node.name)) return 'slate';
    if (/offer|录用|入职/i.test(node.name)) return 'gold';
    if (/等待|待反馈|暂无|未反馈|无回复/.test(node.name)) return 'cyan';
    return 'teal';
  };

  const groups = columns.map((column, index) => {
    const nodes = [...column.values()].sort((a, b) =>
      (index === 1 && stage(a.name) - stage(b.name)) || b.ids.length - a.ids.length
    );
    nodes.forEach((node, i) => {
      node.order = i;
      node.color = `var(--cr-sk-${tone(node, i)})`;
    });
    return nodes;
  });
  const nodes = groups.flat();
  for (const node of nodes) {
    node.incoming.sort((a, b) => a.from.order - b.from.order);
    node.outgoing.sort((a, b) => a.to.order - b.to.order);
  }
  // Keep the smallest ribbons on top so a single application remains selectable.
  edges.sort((a, b) => b.ids.length - a.ids.length);
  const items = [...edges, ...nodes];
  const uid = `cr-sk-${Math.random().toString(36).slice(2)}`;
  const pct = (value, base = total) => {
    const rate = value * 100 / base;
    if (rate > 0 && rate < 0.1) return '<0.1%';
    if (rate > 99.9 && rate < 100) return '>99.9%';
    return `${Number(rate.toFixed(1))}%`;
  };
  const svg = (parent, tag, attrs, content) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (content != null) element.textContent = content;
    parent.append(element);
    return element;
  };
  const viewport = document.createElement('div');
  viewport.className = 'cr-sk-viewport';
  const status = document.createElement('div');
  status.className = 'cr-sk-status';
  status.setAttribute('aria-live', 'polite');
  const label = document.createElement('strong');
  const detail = document.createElement('span');
  status.append(label, detail);
  root.append(viewport, status);

  let previousWidth = 0;
  function draw() {
    const width = Math.max(314, Math.floor(root.clientWidth || container.clientWidth));
    if (width === previousWidth) return;
    previousWidth = width;
    const small = width < 620;
    const narrow = width < 420;
    const bar = narrow ? 6 : 9;
    const maxRows = Math.max(...groups.map(group => group.length));
    const height = Math.max(small ? 225 : 228, maxRows * 56 + 34);
    const top = 37;
    const gap = 11;
    const slot = (node, scale) => Math.max(node.ids.length * scale, node.index === 1 && !small ? 30 : 39);
    const used = (group, scale) => group.reduce((sum, node) => sum + slot(node, scale), gap * (group.length - 1));
    // One shared pixels-per-application scale. Reserve label space independently of flow thickness.
    let low = 0;
    let high = height / total;
    for (let i = 0; i < 28; i++) {
      const mid = (low + high) / 2;
      if (groups.every(group => used(group, mid) <= height)) low = mid;
      else high = mid;
    }
    const scale = low;
    const endInset = small ? 1 : Math.min(128, Math.floor(width * 0.155));
    const chipWidth = small ? Math.min(100, Math.floor(width * 0.244)) : 118;
    const positions = [endInset, Math.round((width - chipWidth - bar) / 2), width - endInset - bar];
    groups.forEach((group, i) => {
      const space = Math.max(0, (height - used(group, scale)) / (group.length + 1));
      let y = top + space;
      for (const node of group) {
        node.x = positions[i];
        node.cy = y + slot(node, scale) / 2;
        node.h = node.ids.length * scale;
        node.y = node.cy - node.h / 2;
        y += slot(node, scale) + gap + space;
        let incoming = 0;
        let outgoing = 0;
        for (const edge of node.incoming) {
          edge.end = node.y + incoming * scale;
          incoming += edge.ids.length;
        }
        for (const edge of node.outgoing) {
          edge.start = node.y + outgoing * scale;
          outgoing += edge.ids.length;
        }
      }
    });

    viewport.replaceChildren();
    const chart = svg(viewport, 'svg', {
      class: 'cr-sk-graphic', viewBox: `0 0 ${width} ${height + top + 5}`, width, height: height + top + 5,
      role: 'group', 'aria-label': `${total} 个岗位，${headings.join('，')}。选择节点或连线可查看对应岗位。`
    });
    const defs = svg(chart, 'defs', {});
    const heading = svg(chart, 'g', {class: 'cr-sk-headings', 'aria-hidden': 'true'});
    headings.forEach((title, i) => {
      svg(heading, 'text', {x: [1, width / 2, width - 1][i], y: 17, 'text-anchor': ['start', 'middle', 'end'][i]}, title);
    });
    for (const [a, b] of [[narrow ? 61 : 85, width / 2 - 46], [width / 2 + 46, width - (narrow ? 61 : 85)]]) {
      if (b - a > 12) svg(heading, 'path', {d: `M${a} 12H${b}m-4 -4 4 4-4 4`});
    }
    const path = (edge, amount = edge.ids.length) => {
      const x = edge.from.x + bar - 0.5;
      const right = edge.to.x + 0.5;
      const mid = (x + right) / 2;
      const h = scale * amount;
      const inset = scale * (edge.ids.length - amount) / 2;
      const start = edge.start + inset;
      const end = edge.end + inset;
      const curve = `M${x},${start}C${mid},${start} ${mid},${end} ${right},${end}`;
      return amount ? `${curve}v${h}C${mid},${end + h} ${mid},${start + h} ${x},${start + h}Z` : curve;
    };

    let active;
    let focused;
    let hovered;
    function highlight(item) {
      if (active === item) return;
      active = item;
      const ids = new Set(item?.ids);
      chart.classList.toggle('cr-sk-exploring', Boolean(item));
      for (const part of items) {
        const count = item ? part.ids.reduce((n, id) => n + Number(ids.has(id)), 0) : 0;
        part.el.classList.toggle('is-linked', count > 0);
        part.el.classList.toggle('is-selected', item === part);
        if (part.slice) part.slice.setAttribute('d', count ? path(part, count) : '');
      }
      label.textContent = item ? item.name : `共 ${total} 个岗位`;
      detail.textContent = item
        ? `${item.ids.length} 个 · 占全部 ${pct(item.ids.length)}` +
          (item.from ? ` · 占来源 ${pct(item.ids.length, item.from.ids.length)}` : '')
        : '点击节点或流线，查看对应岗位';
    }
    function interactive(item, className) {
      const description = `${item.from ? '' : headings[item.index] + '，'}${item.name}，${item.ids.length} 个，占全部 ${pct(item.ids.length)}`;
      const group = svg(chart, 'g', {class: `cr-sk-item ${className}`, tabindex: 0, role: 'button', 'aria-label': description});
      item.el = group;
      const pick = () => onPick({title: item.name, ids: [...item.ids]});
      group.addEventListener('pointerenter', () => { hovered = item; highlight(item); });
      group.addEventListener('pointerleave', () => { hovered = null; highlight(focused); });
      group.addEventListener('focus', () => { focused = item; highlight(item); });
      group.addEventListener('blur', () => { focused = null; highlight(hovered); });
      group.addEventListener('click', pick);
      group.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) pick();
        } else if (event.key === 'Escape') {
          hovered = null;
          group.blur();
        }
      });
      return group;
    }

    edges.forEach((edge, index) => {
      const id = `${uid}-${index}`;
      const gradient = svg(defs, 'linearGradient', {id});
      svg(gradient, 'stop', {offset: '0%', 'stop-color': edge.from.color});
      svg(gradient, 'stop', {offset: '100%', 'stop-color': edge.to.color});
      const group = interactive(edge, 'cr-sk-link');
      const fill = `url(#${id})`;
      svg(group, 'path', {class: 'cr-sk-band', fill, d: path(edge)});
      edge.slice = svg(group, 'path', {class: 'cr-sk-slice', fill});
      if (edge.ids.length * scale < 12) {
        svg(group, 'path', {d: path(edge, 0), fill: 'none', stroke: 'transparent', 'stroke-width': 12, 'pointer-events': 'stroke'});
      }
    });

    for (const node of nodes) {
      const group = interactive(node, 'cr-sk-node');
      const center = node.index === 1;
      const inward = center || small;
      const isRight = node.index === 2;
      const onLeft = isRight ? small : !inward;
      const boxWidth = center ? chipWidth : (small ? Math.min(99, Math.floor(width * 0.254)) : endInset - 5);
      const x = onLeft ? node.x - boxWidth : node.x + bar;
      const single = center && !small;
      const h = single ? 30 : 39;
      const hitHeight = Math.max(26, node.h);
      svg(group, 'rect', {x: node.x - 4, y: node.cy - hitHeight / 2, width: bar + 8, height: hitHeight, fill: 'transparent'});
      svg(group, 'rect', {x: node.x, y: node.y, width: bar, height: node.h, rx: Math.min(3, node.h / 2), fill: node.color});
      svg(group, 'rect', {
        x, y: node.cy - h / 2, width: boxWidth, height: h, rx: 6,
        class: `cr-sk-tag${inward ? ' cr-sk-chip' : ''}`
      });
      const anchor = onLeft ? 'end' : 'start';
      const padding = narrow ? 5 : 8;
      const tx = onLeft ? x + boxWidth - padding : x + padding;
      const maxChars = single ? 5 : Math.floor((boxWidth - 2 * padding) / (narrow ? 11.5 : 13));
      const chars = Array.from(node.name);
      const name = chars.length > maxChars ? `${chars.slice(0, maxChars - 1).join('')}…` : node.name;
      svg(group, 'text', {x: tx, y: node.cy + (single ? 4.5 : -2.5), 'text-anchor': anchor, class: 'cr-sk-name'}, name);
      const sum = svg(group, 'text', {
        x: single ? x + boxWidth - padding : tx, y: node.cy + (single ? 5 : 13),
        'text-anchor': single ? 'end' : anchor, class: 'cr-sk-value'
      }, node.ids.length);
      if (!single && boxWidth >= 87) svg(sum, 'tspan', {dx: 6, class: 'cr-sk-ratio'}, pct(node.ids.length));
    }
    highlight(null);
  }
  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(root);
  return () => {
    observer.disconnect();
    root.remove();
  };
}
