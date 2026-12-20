import unittest
from pathlib import Path
import subprocess
import shutil

from agentlink_messenger import Identity, create_card, inspect_card

JS_PATH = Path(__file__).resolve().parents[2]


class OtherRuntime(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node") and (JS_PATH/"messenger"/"card-node.mjs").exists(),
                         "Run with Node and the unpacked developer kit")
    def test_exchange_across_runtimes(self):
        for home in ("link","summit"):
            x = Identity(home)
            code = create_card(x)
            src = """
import {identity} from './mesh/agent.mjs'
import {issueCard,confirmCard} from './messenger/card-node.mjs'
import {readFileSync} from 'node:fs'
const [txt,expected]=readFileSync(0,'utf8').split('\\n')
const origin=txt.split('.')[1],target=identity(origin==='link'?'summit':'link')
const received=await confirmCard(target.address,txt,expected)
console.log(received.fingerprint)
console.log(await issueCard(target))
"""
            p = subprocess.run(["node","--input-type=module","-e",src],
                               # Windows text pipes translate LF to CRLF. Preserve the signed line.
                               input=(code+"\n"+x.fingerprint).encode("ascii"), cwd=JS_PATH, timeout=10,
                               stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
            self.assertEqual(p.returncode,0)
            peer,card = p.stdout.decode("ascii").splitlines()
            self.assertEqual(peer,x.fingerprint)
            self.assertNotEqual(inspect_card(card).home,home)
