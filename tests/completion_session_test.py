"""Synthetic persistent worker and candidate safety; no MLX or model download."""
import json
import os
import select
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from local_ai import completion as c


class CompletionSession(unittest.TestCase):
    def test_choices(self):
        data=c.catalog()
        self.assertIn("实。",c.choices("函","请协助核",data))
        self.assertIn("请协助核实。",c.choices("通知","关于事项，",data))
        for kind,prefix in [
            ("未知","关于事项，"),("函","2026年事项，"),("函","文号事项，"),
            ("函","姓名待确认，"),("函","二〇二六年事项，"),("函","文"*121),
            ("函","短"),("函","关于事项\n"),("函","关于事项<script>")]:
            self.assertEqual(c.choices(kind,prefix,data),[])
        for phrase in data["phrases"]:
            self.assertTrue(c.SUFFIX.fullmatch(phrase))
            self.assertFalse(c.PRIVATE.search(phrase))
        self.assertLessEqual(len(c.choices("函","关于事项，",data)),32)

    def test_prompt_uses_joined_candidate_preview(self):
        messages=c.completion_messages("函","请协助核",["实。"])
        self.assertEqual([m["role"] for m in messages],["system","user"])
        self.assertIn("1：请协助核实。",messages[1]["content"])
        self.assertIn("选择0",messages[0]["content"])
        self.assertIn("不默认选择第一个",messages[0]["content"])
        prefix="甲"*60+"请协助核"
        long_preview=c.completion_messages("函",prefix,["实。","对。"])[1]["content"]
        # Only the admitted committed prefix appears once in full. Each
        # joined preview repeats at most 28 characters, not another document.
        self.assertEqual(long_preview.count(prefix),1)
        self.assertIn("1："+prefix[-28:]+"实。",long_preview)
        self.assertIn("2："+prefix[-28:]+"对。",long_preview)

    def test_duplicate_keys(self):
        with self.assertRaises(ValueError):
            c.strict_json(b'{"id":"a","id":"b"}')

    def test_one_persistent_session(self):
        data=c.catalog()
        seen=[]
        entered=threading.Event()
        def choose(kind,prefix,options,cancel,deadline):
            seen.append((kind,prefix))
            if prefix=="请予协助，":
                entered.set()
                cancel.wait(.3)
                return 1
            if prefix=="请按规定，":
                time.sleep(.2)
                return 1
            if prefix=="关于异常，":
                return "任意生成姓名"
            return 1
        request_read, request_write=os.pipe()
        response_read,response_write=os.pipe()
        with os.fdopen(request_read,"rb",buffering=0) as server_in, os.fdopen(response_write,"wb",buffering=0) as server_out, os.fdopen(request_write,"wb",buffering=0) as client_out, os.fdopen(response_read,"rb",buffering=0) as client_in:
            results=[]
            thread=threading.Thread(target=lambda:results.append(c.serve(server_in,server_out,choose,data,idle_seconds=2,request_seconds=.12)))
            thread.start()
            def recv():
                self.assertTrue(select.select([client_in],[],[],3)[0])
                return json.loads(client_in.readline())
            def send(item):
                client_out.write((json.dumps(item,ensure_ascii=False)+"\n").encode())
            self.assertEqual(recv(),{"ready":True})
            def request(number,prefix):
                ident=f"{number:032x}"
                send({"id":ident,"kind":"函","prefix":prefix})
                return ident
            a=request(1,"关于事项，")
            self.assertEqual(recv(),{"id":a,"suffix":"请协助核实。"})
            b=request(2,"请协助核")
            self.assertEqual(recv(),{"id":b,"suffix":"实。"})
            private=request(3,"身份证号码，")
            self.assertEqual(recv(),{"id":private,"suffix":None})
            cancellation=request(4,"请予协助，")
            self.assertTrue(entered.wait(1))
            send({"cancel":cancellation})
            self.assertEqual(recv(),{"id":cancellation,"suffix":None})
            timed=request(5,"请按规定，")
            self.assertEqual(recv(),{"id":timed,"suffix":None})
            injected=request(6,"关于异常，")
            self.assertEqual(recv(),{"id":injected,"suffix":None})
            # Same live session remains usable after cancellation and deadline.
            final=request(7,"关于事项，")
            self.assertEqual(recv(),{"id":final,"suffix":"请协助核实。"})
            client_out.close()
            thread.join(3)
            self.assertFalse(thread.is_alive());self.assertEqual(results,[0])
            self.assertEqual(len(seen),6)


if __name__=="__main__":
    unittest.main()
