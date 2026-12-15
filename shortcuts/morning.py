"""Build an optional, local iCloud city handoff and read today's short briefing."""
from argparse import ArgumentParser
from pathlib import Path
import plistlib

if __package__:
    from .build import text, token, uid, variable, verify
else:
    from build import text, token, uid, variable, verify

ROOT = '/OrbitMorning'
CITY = ROOT + '/City.txt'
VOICE = 'Brief'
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
        'Orbit 早安 · v1\n每次运行定位一次，仅在 iCloud 云盘的快捷指令目录保存城市、省州、国家、时区和时间。'
        '不保存经纬度、街道或轨迹。首次请解锁运行并授权。只朗读与当天和当前城市一致的简短晨报。'))
    location = add('getcurrentlocation', 'Current Location')
    city = add('gettext', 'Text', WFTextActionText=text(value(location, 'City')))
    valid = add('text.match', 'Matches', text=text(city),
                WFMatchTextPattern=r"\A[\p{L}\p{M}][\p{L}\p{M}\p{N} .’'()-]{0,79}\z")
    has_city = start(valid)
    now = add('date', 'Date', WFDateActionMode='Current Date')
    instant, zone, today = stamp(DATE_TIME), stamp('VV'), stamp('yyyy-MM-dd')
    folder = add('file.createfolder', 'Created Folder', WFFilePath=text(ROOT))
    record = add('gettext', 'Text', WFTextActionText=text(
        'ORBIT_CITY_1\n', instant, '\n', zone, '\n', city, '\n',
        value(location, 'State'), '\n', value(location, 'Country'), '\nEND'))
    saved = add('documentpicker.save', 'Saved File', WFInput=token(record), WFAskWhereToSave=False,
                WFFileDestinationPath=text(CITY), WFSaveFileOverwrite=True)
    complete = start(saved)
    # A folder may still be empty at wake-up. Look up only a file that exists.
    files = add('file.getfoldercontents', 'Contents of Folder', WFFolder=token(folder), Recursive=False)
    loop = uid()
    add('repeat.each', WFControlFlowMode=0, GroupingIdentifier=loop, WFInput=token(files))
    item = variable('Repeat Item')
    match = add('text.match', 'Matches', text=text(value(item, 'Name')),
                WFMatchTextPattern=r'\ABrief(?:\.txt)?\z', WFMatchTextCaseSensitive=True)
    picked = start(match)
    add('detect.text', 'Text', WFInput=token(item))
    otherwise(picked)
    add('nothing')
    end(picked)
    content = add('repeat.each', 'Repeat Results', WFControlFlowMode=2, GroupingIdentifier=loop)
    # Never read an old edition, an unfamiliar file or another city's forecast aloud.
    found = add('text.match', 'Matches', text=text(content), WFMatchTextPattern=text(
        r'\AORBIT_SPEECH_1 ', today, r'\n(?:[^\n|]{1,80}\|)*\Q', city,
        r'\E(?:\|[^\n|]{1,80})*\n早安[^\n]{1,300}\nEND\s*\z'))
    current = start(found)
    spoken = add('text.match', 'Matches', text=text(found), WFMatchTextPattern=r'(?m)^早安[^\n]{1,300}$')
    sentence = add('gettext', 'Text', WFTextActionText=text(spoken))
    add('speaktext', WFInput=token(sentence), WFSpeakTextLanguage='zh-CN', WFSpeakTextWait=True)
    otherwise(current)
    notify('城市信息已保存。暂时没有匹配今天和当前城市的晨报。')
    end(current)
    otherwise(complete)
    notify('城市未能保存，请检查 iCloud 云盘。')
    end(complete)
    otherwise(has_city)
    notify('未识别出城市，已保留上次信息。')
    end(has_city)
    add('nothing')
    return dict(WFWorkflowName='Orbit 早安', WFWorkflowActions=actions, WFWorkflowClientVersion='4018.0.4',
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
