"""Generate portable Folio workflows or compare the shipped Apple archives with their source."""
import argparse
from pathlib import Path
import plistlib
import re
import subprocess
from uuid import uuid4

ROOT = Path(__file__).resolve().parent
WORKFLOWS = {'Folio Capture': True, 'Folio Note': False}


def uid():
    return str(uuid4()).upper()


def token(value):
    return dict(Value=value, WFSerializationType='WFTextTokenAttachment')


def variable(name):
    return dict(Type='Variable', VariableName=name)


def text(*parts):
    """Shortcuts measures attachment offsets in UTF-16 code units."""
    raw = ''
    attachments = {}
    for part in parts:
        if isinstance(part, str):
            raw += part
        else:
            offset = len(raw.encode('utf-16-le')) // 2
            attachments[f'{{{offset}, 1}}'] = part
            raw += '\ufffc'
    return dict(WFSerializationType='WFTextTokenString',
                Value=dict(string=raw, attachmentsByRange=attachments))


def workflow(name, images):
    actions = []

    def action(kind, output=None, **params):
        if output:
            params['UUID'] = uid()
        actions.append(dict(WFWorkflowActionIdentifier='is.workflow.actions.' + kind,
                            WFWorkflowActionParameters=params))
        if output:
            return dict(Type='ActionOutput', OutputUUID=params['UUID'], OutputName=output)

    def if_present(value):
        group = uid()
        action('conditional', WFControlFlowMode=0, GroupingIdentifier=group, WFCondition=100,
               WFInput=dict(Type='Variable', Variable=token(value)))
        return group

    def stamp(pattern):
        return action('format.date', 'Formatted Date', WFDate=text(now), WFDateFormatStyle='Custom',
                      WFDateFormat=pattern, WFDateFormatString=pattern, WFTimeFormatStyle='None')

    def save(file, index, extension):
        path = text('/记账待导入/', day, '/', stamp_id, '_', salt1, salt2, '_', index, extension)
        action('documentpicker.save', 'Saved File', WFInput=token(file), WFAskWhereToSave=False,
               WFFileDestinationPath=path, WFSaveFileOverwrite=False)

    incoming = dict(Type='ExtensionInput')
    group = if_present(incoming)
    action('getvariable', 'Shortcut Input', WFVariable=token(incoming))
    action('conditional', WFControlFlowMode=1, GroupingIdentifier=group)
    if images:
        action('takescreenshot', 'Screenshot')
    else:
        action('ask', 'Provided Input', WFAskActionPrompt='补充截图里没写的信息，可打字或听写。',
               WFInputType='Text', WFAllowsMultilineText=True)
    result = action('conditional', 'If Result', GroupingIdentifier=group, WFControlFlowMode=2)

    # All items in one share receive the same timestamp and six-digit batch number.
    now = action('date', 'Date', WFDateActionMode='Current Date')
    day = stamp('yyyy-MM-dd')
    stamp_id = stamp('yyyy-MM-dd_HHmmssSSS')
    salt1 = action('number.random', 'Random Number', WFRandomNumberMinimum=100, WFRandomNumberMaximum=999)
    salt2 = action('number.random', 'Random Number', WFRandomNumberMinimum=100, WFRandomNumberMaximum=999)

    if images:
        loop = uid()
        action('repeat.each', WFControlFlowMode=0, GroupingIdentifier=loop, WFInput=token(result))
        png = action('image.convert', 'Converted Image', WFInput=token(variable('Repeat Item')),
                     WFImageFormat='PNG', WFImagePreserveMetadata=False)
        save(png, variable('Repeat Index'), '.png')
        action('repeat.each', 'Repeat Results', WFControlFlowMode=2, GroupingIdentifier=loop)
    else:
        nonempty = if_present(result)
        iso = stamp("yyyy-MM-dd'T'HH:mm:ssXXX")
        note = action('gettext', 'Text', WFTextActionText=text('Folio · ', iso, '\n', result))
        save(note, '1', '.txt')
        action('conditional', 'If Result', WFControlFlowMode=2, GroupingIdentifier=nonempty)
    action('nothing')
    inputs = ['WFImageContentItem'] if images else ['WFStringContentItem', 'WFRichTextContentItem']
    return dict(WFWorkflowName=name, WFWorkflowActions=actions, WFWorkflowClientVersion='4018.0.4',
                WFWorkflowMinimumClientVersion=900, WFWorkflowMinimumClientVersionString='900',
                WFWorkflowInputContentItemClasses=inputs, WFWorkflowTypes=['ActionExtension'],
                WFWorkflowHasShortcutInputVariables=True, WFWorkflowHasOutputFallback=False,
                WFQuickActionSurfaces=[], WFWorkflowImportQuestions=[], WFWorkflowOutputContentItemClasses=[],
                WFWorkflowIcon=dict(WFWorkflowIconStartColor=463140863 if images else 946986751,
                                    WFWorkflowIconGlyphNumber=61454 if images else 59511))


def canonical(data):
    """Ignore fresh action IDs while preserving all references between workflow actions."""
    ids = {}

    def normalize(value):
        if isinstance(value, list):
            return [normalize(v) for v in value]
        if isinstance(value, dict):
            return {k: normalize(v) for k, v in sorted(value.items())}
        if isinstance(value, str) and re.fullmatch(r'[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}', value):
            return ids.setdefault(value, len(ids))
        return value

    return normalize(data)


def verify(path, source):
    """Check the archive signature against its embedded key and compare every action offline."""
    packet = path.read_bytes()
    if packet[:8] != b'AEA1\0\0\0\0':
        raise ValueError('Expected a signed Apple Archive')
    metadata = plistlib.loads(packet[12:12 + int.from_bytes(packet[8:12], 'little')])
    if set(metadata) != {'SigningCertificateChain'}:
        raise ValueError('Unexpected archive metadata')
    leaf = metadata['SigningCertificateChain'][0]
    public = subprocess.check_output(['openssl', 'x509', '-pubkey', '-noout', '-inform', 'der'], input=leaf)
    der = subprocess.check_output(['openssl', 'pkey', '-pubin', '-outform', 'der'], input=public)
    archive = subprocess.check_output(['aea', 'decrypt', '-i', str(path), '-sign-pub-value', 'hex:' + der[-65:].hex()])
    entries = subprocess.check_output(['aa', 'list'], input=archive).splitlines()
    if [entry for entry in entries if entry not in (b'', b'.')] != [b'Shortcut.wflow']:
        raise ValueError('Expected a single workflow')
    actual = plistlib.loads(archive[archive.index(b'bplist00'):])
    # Signing takes the name from the file and substitutes the current client version.
    source.pop('WFWorkflowName')
    actual_version = actual.pop('WFWorkflowClientVersion')
    source.pop('WFWorkflowClientVersion')
    if not re.fullmatch(r'[0-9.]+', actual_version) or canonical(actual) != canonical(source):
        raise ValueError(f'Unexpected workflow content in {path.name}')
    print('Verified', path.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', action='store_true', help='Verify the bundled signed workflows on macOS')
    args = parser.parse_args()
    for name, images in WORKFLOWS.items():
        source = workflow(name, images)
        path = ROOT / (name + '.shortcut')
        if args.verify:
            verify(path, source)
        else:
            output = ROOT / 'build' / path.name
            output.parent.mkdir(exist_ok=True)
            output.write_bytes(plistlib.dumps(source, fmt=plistlib.FMT_BINARY, sort_keys=False))
            print('Generated unsigned workflow', output.name)


if __name__ == '__main__':
    main()
