"""Build a city-only iCloud handoff. No speaking, messaging or continuous tracking."""
from argparse import ArgumentParser
from pathlib import Path
import plistlib

if __package__:
    from .build import text, token, uid, verify
else:
    from build import text, token, uid, verify

ROOT = '/OrbitMorning'
CITY = ROOT + '/City.txt'
DATE_TIME = "yyyy-MM-dd'T'HH:mm:ssXXX"


def workflow():
    actions = []

    def add(kind, output=None, **p):
        if output:
            p['UUID'] = uid()
        actions.append(dict(WFWorkflowActionIdentifier='is.workflow.actions.' + kind,
                            WFWorkflowActionParameters=p))
        if output:
            return dict(Type='ActionOutput', OutputUUID=p['UUID'], OutputName=output)

    def value(item, key):
        return {**item, 'Aggrandizements': [
            dict(Type='WFPropertyVariableAggrandizement', PropertyName=key)]}

    def stamp(pattern):
        return add('format.date', 'Formatted Date', WFDate=text(now), WFDateFormatStyle='Custom',
                   WFDateFormat=pattern, WFDateFormatString=pattern, WFTimeFormatStyle='None')

    def start(item):
        group = uid()
        add('conditional', WFControlFlowMode=0, GroupingIdentifier=group, WFCondition=100,
            WFInput=dict(Type='Variable', Variable=token(item)))
        return group

    def otherwise(group):
        add('conditional', WFControlFlowMode=1, GroupingIdentifier=group)

    def end(group):
        return add('conditional', 'If Result', WFControlFlowMode=2, GroupingIdentifier=group)

    def notify(message):
        add('nothing')
        add('notification', WFNotificationActionSound=False, WFNotificationActionTitle=text('Orbit'),
            WFNotificationActionBody=text(message))

    add('comment', WFCommentActionText=(
        'Orbit 更新城市 · v1\n每次运行定位一次，仅在 iCloud 云盘的快捷指令目录保存城市、省州、国家、时区和时间。'
        '不保存经纬度、街道或轨迹。首次请解锁运行并授权。保存成功后静默结束，无需每天确认。'))
    location = add('getcurrentlocation', 'Current Location')
    city = add('gettext', 'Text', WFTextActionText=text(value(location, 'City')))
    valid = add('text.match', 'Matches', text=text(city),
                WFMatchTextPattern=r"\A[\p{L}\p{M}][\p{L}\p{M}\p{N} .’'()-]{0,79}\z")
    has_city = start(valid)
    now = add('date', 'Date', WFDateActionMode='Current Date')
    instant, zone = stamp(DATE_TIME), stamp('VV')
    add('file.createfolder', 'Created Folder', WFFilePath=text(ROOT))
    record = add('gettext', 'Text', WFTextActionText=text(
        'ORBIT_CITY_1\n', instant, '\n', zone, '\n', city, '\n',
        value(location, 'State'), '\n', value(location, 'Country'), '\nEND'))
    saved = add('documentpicker.save', 'Saved File', WFInput=token(record), WFAskWhereToSave=False,
                WFFileDestinationPath=text(CITY), WFSaveFileOverwrite=True)
    complete = start(saved)
    add('nothing')
    otherwise(complete)
    notify('城市未能保存，请检查 iCloud 云盘。')
    end(complete)
    otherwise(has_city)
    notify('未识别出城市，已保留上次信息。')
    end(has_city)
    add('nothing')
    return dict(WFWorkflowName='Orbit 更新城市', WFWorkflowActions=actions, WFWorkflowClientVersion='4018.0.4',
                WFWorkflowMinimumClientVersion=900, WFWorkflowMinimumClientVersionString='900',
                WFWorkflowIcon=dict(WFWorkflowIconStartColor=4274264319, WFWorkflowIconGlyphNumber=59524),
                WFWorkflowInputContentItemClasses=[], WFWorkflowOutputContentItemClasses=[],
                WFWorkflowHasShortcutInputVariables=False, WFWorkflowHasOutputFallback=False,
                WFQuickActionSurfaces=[], WFWorkflowImportQuestions=[], WFWorkflowTypes=[])


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--build', type=Path)
    group.add_argument('--verify', type=Path)
    args = parser.parse_args()
    if args.build:
        with args.build.open('xb') as target:
            plistlib.dump(workflow(), target, fmt=plistlib.FMT_BINARY, sort_keys=False)
    else:
        verify(args.verify, workflow())
