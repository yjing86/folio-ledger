"""The optional iPhone shortcut should have one tightly scoped city handoff."""
from pathlib import Path
import plistlib
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from shortcuts import morning


class Morning(unittest.TestCase):
    def setUp(self):
        data = morning.workflow()
        self.assertEqual(plistlib.loads(plistlib.dumps(data)), data)
        self.actions = data['WFWorkflowActions']
        self.names = [a['WFWorkflowActionIdentifier'].removeprefix('is.workflow.actions.') for a in self.actions]
        self.params = [a['WFWorkflowActionParameters'] for a in self.actions]

    def test_no_unscoped_location_or_network_output(self):
        self.assertEqual(self.names.count('getcurrentlocation'), 1)
        self.assertEqual(self.names.count('documentpicker.save'), 1)
        self.assertFalse(set(self.names) - {'comment','getcurrentlocation','gettext','text.match',
            'date','format.date','file.createfolder','documentpicker.save','file.getfoldercontents',
            'conditional','notification','nothing'})
        save = self.params[self.names.index('documentpicker.save')]
        self.assertEqual(save['WFFileDestinationPath']['Value']['string'], '/OrbitMorning/City.txt')
        self.assertEqual(save['WFSaveFileOverwrite'], True)
        ref = self.params[self.names.index('getcurrentlocation')]['UUID']
        properties = []
        def visit(value):
            if isinstance(value, dict):
                if value.get('OutputUUID') == ref:
                    properties.append(value['Aggrandizements'][0]['PropertyName'])
                for item in value.values():
                    visit(item)
            elif isinstance(value, list):
                for item in value:
                    visit(item)
        visit(self.params)
        self.assertEqual(properties, ['City','State','Country'])

    def test_no_speech_or_inbound_file_read(self):
        self.assertNotIn('speaktext',self.names)
        self.assertNotIn('file.getfoldercontents',self.names)
        self.assertNotIn('detect.text',self.names)
        self.assertNotIn('Brief.txt',repr(self.params))
        self.assertEqual(self.names.count('format.date'),2)

    def test_branches_and_action_outputs_are_well_formed(self):
        stack,known=[],set()
        for name,p in zip(self.names,self.params):
            if 'WFControlFlowMode' in p:
                group=(name,p['GroupingIdentifier'])
                if p['WFControlFlowMode']==0:
                    stack.append(group)
                elif p['WFControlFlowMode']==1:
                    self.assertEqual(stack[-1],group)
                else:
                    self.assertEqual(stack.pop(),group)
            for ref in re.findall(r"'OutputUUID': '([^']+)'",repr(p)):
                self.assertIn(ref,known)
            if 'UUID' in p:
                known.add(p['UUID'])
        self.assertFalse(stack)
