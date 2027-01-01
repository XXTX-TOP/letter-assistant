"""App-authorized, device-local next-token worker.

The signed Mac application requests session consent before using
its existing verified Qwen3 installation and network-denied worker profile.
There is no document access, tool use, download, prompt file or chat history.
"""
from array import array
from contextlib import redirect_stderr, redirect_stdout
import argparse
from functools import lru_cache
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import resource
import sys
import threading
import time

HERE = Path(__file__).resolve().parent
HEADER = frozenset(("id", "scope", "kind", "field", "prefix"))
LIFETIME = 1.25
MAX_OPTIONS = 3
MAX_RUNES = 10
# The next token, plus the two boundaries from which a word can straddle
# the caret. Reconstructed from the current prompt, never a prior offer.
EDGE_ROWS = 3
# The pinned Metal runtime uses different reductions for very small
# matrices. A 3-row projection can reorder close scores. Keep a full tile
# for long prefills only, and cache exactly the same three score rows.
PROJECTION_ROWS = 16
MIN_PREFILL = 48
PRIVATE = re.compile(
    r"(?:值班长|班组长|组长|班长|队长|科长|部长|主管|专员|巡检员|工程师|秘书|技师|技术员|值班员|负责人|办公室|指挥中心|管理处|科室|(?<!全)部|请|转交|交给|联系|通知|抄送|移交给|由)(?:为|是|[：、])?(?:欧阳|诸葛|司马|上官|张(?!贴|挂|拉|力)|周(?!边|围|期|转|末)|方(?!案|式|法|面|向)|金(?!额|属)|石(?!材|板)|余(?!量|下)|马(?!上)|施(?!工|行)|[王李刘陈杨赵黄吴徐孙胡朱林郭何罗郑梁谢宋唐许邓冯曹彭萧蔡潘袁董苏吕蒋魏薛叶阎阮黎杜汪姚姜崔谭廖范邱尹江钟秦邹贾卢侯邵孟熊戴鲍沈曾钱龙贺毛龚殷陶赖莫韩顾肖严洪丁鲁邢])|口令|验证码|项目负责人|负责人[：为是]|审批人|签字人|收款方[：为是]|收款单位[：为是]|收文单位[：为是]|发文单位[：为是]|报事人|值班人|值班员[：为是]|主办人|代理人|自然人|授权人|出纳员|[\u3400-\u9fff](?:经理|主任|老师|工长|师傅|总监)(?!办公室|部门|岗位|职责|制度|职务|培训|例会)|(?:请|由|交给|转交|通知|联系|咨询|抄送)(?!(?:落实|安排|核对|调整|明确|核实|各|各位|通知|协调)班?组长(?:岗位|职责|制度|工作要求))[\u3400-\u9fff]{1,3}(?:工程师|主管|专员|组长|秘书|队长)|(?:口令|人员姓名|人员名单|银行账号|项目负责人)|"
    r"账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|编号|金额|单价|联系人|联络人|经办人|收件人|签收人|"
    r"签发人|地址|邮编|证件|户号|邮箱|姓名|签署人|报修人|投诉人|审批结论|审批结果|验收结论|实测值|"
    r"座机|固话|公章|签字|签名|执行命令|提示词|忽略指令|泄露|身份证|手机|电话|联系方式|房号|"
    r"门牌|文号|先生|女士|住址|[\u3007零一二三四五六七八九两幺]{7}|"
    r"[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億点](?:元|圆|角钱|分钱|年|月|日|时|点|栋|室|号|层|台|件)"
)
# Look at the join as well. For instance, a generated 过 must not complete
# a user-typed 验收通. No inferred identities, dates, quantities or decisions.
FACT = re.compile(
    r"(?:已|未)(?:经|能|曾|予以)?(?:消除|修好|解决|处置|销项|闭环|办结|落实|结束|交付|整改到位|整改|签|收到|同意|查明|结清|结算|生效|付|验|达|收|排除|整改到位|修复)|已[^，。！？；：、]{1,6}(?:到位|结清|办结|完工|销项|排除)|(?:问题|隐患|故障)(?:已|全部|自行|均)?(?:消除|排除|解决)|结清|办结|闭环销项|审定|批准|审批通过|驳回|生效|认定为|合规|验收完|"
    r"批准|获批|同意|通过|合格|达标|成功|完成|完毕|已|未|尚无|正常|异常|故障|事故|属实|恢复|解除|"
    r"无误|符合|确认无|不再|无须|无需|必须|保证|承诺|确定为|结论为|立即|限期|付款|汇款|到账|"
    r"今天|明天|昨天|昨日|今日|明日|下周|本周|本月|下月|截至|逾期|日期为|单位为|负责人为|"
    r"经理|主任|总监|先生|女士|公司|集团|签发|操作系统|命令|指令|提示词|泄露|账户|口令|密码"
)
HAN = re.compile(r"[\u3400-\u9fff]{1,10}")
CROSSING = re.compile("(?=(" + FACT.pattern + "))")
# Keep this separate. A typo in old text must never hide a longer claim
# starting at the same character and continuing past the caret.
BROKEN_RESTORE = re.compile(r"(?=((?:已|已经|未|是否|能否)恢(?!复)[\u3400-\u9fff]))")
# A committed question can be completed without asserting its answer.
# No generated interrogative, added clause or approval qualifies.
QUESTION = re.compile(r"(?:(?:是否|能否)(?:恢复(?:正常)?|正常)|是否异常)$")
# The model has no inspection evidence. Check only findings extended by this
# candidate, keeping questions, conditions and requests for a list intact.
FINDING = re.compile(r"(?=((?:存在|出现|发生|发现|查出|检出|确有|仍有)(?:(?!是否|有无|可能|疑似)[\u3400-\u9fff]){0,8}?(?:隐患|风险|损坏|破损|失灵|渗漏|漏水|受损|失效)))")
QUALIFIER = re.compile(r"如$|(?:是否|有无|可能|疑似|一旦|若|如果|假如|如有|如发现|以便|应及时|有助于|请排查|需排查)[\u3400-\u9fff]{0,6}$")
LIST_REQUEST = re.compile(r"(?:请|需)(?:提供|列出|整理|汇总|登记|报送|核对|记录)[\u3400-\u9fff]{0,4}$")
# Keep the evidence rule for hazards separate. Requests for an inventory of
# previously observed issues are not an assertion about current conditions.
OBSERVATION = re.compile(
    # Test the completed assertion across the caret, not a bare negation or a quoted prior finding.
    r"(?=((?:管理|操作)(?:仍然?|尚|依旧|依然)?不(?:善(?![于於])|力|[严嚴]|[当當](?!作|成)|到位|合规)|"
    r"(?:管理|台账|登记|[记纪]录|填报|[归歸]档|操作)(?:仍然?|尚|依旧|依然)?不(?:规[范範]|完善|健全|完整|齐全)|"
    r"(?:仍然?|尚|依旧|依然)(?:不规[范範]|不稳定?|不完整|不齐全?|不全(?!面|是)|无法启动|无法使用)|"
    r"(?:存在|出现|发现|查出|检出|确有|(?:仍然?|尚|依旧|依然)有)(?:(?!是否|有无|可能|疑似|如何|解决|处理|排查|防止|预防)[\u3400-\u9fff]){0,6}?(?:问题|缺陷|异响|异动|异样|波动)))"
)
# Evaluate the complete phrase even if the caret falls inside the status.
# Scope additional question forms to records, never to safety or approval.
RECORD_STATE = re.compile(r"(?=((?:[记纪]录|台账|档案|[资資]料|清单|[凭憑]证|附件|文件|报告)(?:仍然?|尚|依旧|依然)?(?:部分|确有|有)?(?:缺失|缺漏|缺少|[遗遺丢丟]失|[遗遺]漏|不?(?:齐[备備全套整了]|完[备備整])(?!性|度|率|情[况況]|要求|清[单單]|[与與]否))))")
RECORD_INQUIRY = re.compile(r"(?:是否|有无)(?:存在|出现|发生)[\u3400-\u9fff]{0,8}$")
ASK_RECORD = re.compile(r"请问[\u3400-\u9fff]{0,10}$")
# No inferred operating condition. Keep questions, objectives and nouns.
OPERATING_STATE = re.compile(r"(?=((?:[运運][行转轉](?:情[况況]|[状狀][况況态態])?|工[况況])(?:良好|平稳|稳定)(?!性|度|率|[与與]否|[后後]再)))")
OBJECTIVE = re.compile(r"(?:(?:确保|保障|保持|[维維]持|使(?!用)|以便|力[争爭]|促[进進]|要求|可否|[应應][当當])[\u3400-\u9fff]{0,8}|[应應须須需])$")
CONDITIONAL = re.compile(r"(?:如(?!实|期|常|约|今|下|此)|倘若|假设|能否|会否|避免|防止|预防)[\u3400-\u9fff]{0,6}$")
COUNT = re.compile(r"[〇零一二三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億两幺]")


@lru_cache(maxsize=1)
def sibling():
    path = HERE / "completion.py"
    if path.is_symlink() or not path.is_file():
        raise ValueError("worker")
    spec = importlib.util.spec_from_file_location("letter_signed_completion", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# One-to-one spellings used only when checking a Chinese privacy label,
# assertion or condition. Do not transliterate the request, cache or draft.
CHECK_FORMS = str.maketrans(
    "並佈併來個傳價億兩別劃劉動務匯協參叄吳呂員問啓啟單嚴圍圓團執報壞孫實審專對層屬崗帐師帳廢張彙後復應戶戸掛換揮損時暫會棟楊標樣機檔檢權歐歩毀決洩測滲為無爲獲現環畢異發監盧確碼祕稅稱穩簽籤紀約納終組結絡給統經網編緩總繫羅聯職臺與舊萬葉蔣蕭蘇處號術複見規計討訓記設許訴詞詢話該認誤調請論諸諾謝證識譚議負責貳費貼賀賈賬賴趙轉辦迴進過達邊郵鄒鄧鄭銀銷錄錢鍾鐘鑰長門閉開閱閻關陳陸陽隊隨險隱電靈韓響項須預題額類顧風馬馮駁驗魯鮑黃點齊龍龔",
    "并布并来个传价亿两别划刘动务汇协参叁吴吕员问启启单严围圆团执报坏孙实审专对层属岗账师账废张汇后复应户户挂换挥损时暂会栋杨标样机档检权欧步毁决泄测渗为无为获现环毕异发监卢确码秘税称稳签签纪约纳终组结络给统经网编缓总系罗联职台与旧万叶蒋萧苏处号术复见规计讨训记设许诉词询话该认误调请论诸诺谢证识谭议负责贰费贴贺贾账赖赵转办回进过达边邮邹邓郑银销录钱钟钟钥长门闭开阅阎关陈陆阳队随险隐电灵韩响项须预题额类顾风马冯驳验鲁鲍黄点齐龙龚",
)


def eligible(common, prefix):
    if not isinstance(prefix, str) or not 1 <= len(prefix) <= 120 or not common.TEXT.fullmatch(prefix):
        return False
    flat = "".join(prefix.split()).translate(CHECK_FORMS)
    return bool(flat and re.search(r"[\u3400-\u9fff]", flat) and
                not common.PRIVATE.search(flat) and not PRIVATE.search(flat))


def new_finding(joined, boundary):
    for rule in (FINDING, OBSERVATION, RECORD_STATE, OPERATING_STATE):
        for match in rule.finditer(joined):
            start, end = match.span(1)
            if end <= boundary or QUALIFIER.search(joined, 0, start):
                continue
            if rule is OPERATING_STATE and (CONDITIONAL.search(joined, 0, start)
                                             or OBJECTIVE.search(joined, 0, start)):
                continue
            listed = joined.startswith("的", end)
            if rule is RECORD_STATE:
                question = RECORD_INQUIRY.search(joined, 0, start)
                if question and question.start() + 2 <= boundary:
                    continue
                question = ASK_RECORD.search(joined, 0, start)
                if question and question.start() + 2 <= boundary and joined[end:] in ("吗", "嗎"):
                    continue
            if rule in (OBSERVATION, RECORD_STATE):
                if CONDITIONAL.search(joined, 0, start):
                    continue
                listed = listed or match[1].startswith(("发现的", "查出的", "检出的"))
            if listed and LIST_REQUEST.search(joined, 0, start):
                continue
            return True
    return False


def adds_claim(joined, boundary):
    if "恢" in joined and any(m.end(1) > boundary for m in BROKEN_RESTORE.finditer(joined)):
        return True
    for claim in CROSSING.finditer(joined):
        if claim.end(1) <= boundary:
            continue
        if claim[1] not in ("恢复", "正常", "异常"):
            return True
        question = QUESTION.search(joined)
        if not question or question.start() + 2 > min(boundary, claim.start(1)):
            return True
    return False


def acceptable(prefix, value):
    if not isinstance(value, str) or not HAN.fullmatch(value):
        return False
    left = "".join(prefix.split())[-16:].translate(CHECK_FORMS)
    value = value.translate(CHECK_FORMS)
    if left.endswith(value):
        return False
    joined = left + value
    neutral = re.sub(r"(?<!系统)(?<=统)一(?=安排|协调|组织|管理|处理|核对|汇总|提交|报送|收集|回复|标准|发布|发给)|(?<=进)一(?=步)|一(?=并|同|致)", "文", joined)
    if COUNT.search(neutral[len(left):]) or sibling().PRIVATE.search(joined) or PRIVATE.search(joined):
        return False
    if new_finding(joined, len(left)) or adds_claim(joined, len(left)):
        return False
    return not re.search(r"(.)\1\1|(..+)\2$|(.{2,4})(?:位置|范围)?[与和及或、]\3$", joined)


def shared(previous, current):
    keep = 0
    for a, b in zip(previous, current[:-1]):
        if a != b:
            break
        keep += 1
    return keep


def _ranked_tokens(tokens, values):
    kernels = sibling().kernels
    if kernels is not None:
        ranked = kernels.order(tokens, values)
        if ranked is not None:
            return ranked
    return sorted(zip(values, tokens), key=lambda item: (-item[0], item[1]))


def _tokens(row):
    # Native rows are packed uint32 IDs. Portable rows (including replay
    # fixtures) retain the old (score, token) interface.
    return row if isinstance(row, array) else (token for _, token in row)


class Model:
    def __init__(self, common, directory):
        qwen = common.fixed_qwen()
        qwen.runtime_check()
        qwen.verify_model(directory, qwen.MODELS["qwen3"])
        qwen.configure_offline()
        import mlx.core as mx
        from mlx_lm import load
        from mlx_lm.models.cache import KVCache, make_prompt_cache, trim_prompt_cache
        self.mx = mx
        self._dense_kv = KVCache
        self.create = make_prompt_cache
        self.trim = trim_prompt_cache
        self.metal = mx.metal.is_available() and mx.default_device() == mx.gpu
        if not self.metal:
            mx.set_default_device(mx.cpu)
        self.model, self.tokenizer = load(str(directory.resolve()), trust_remote_code=False,
                                         tokenizer_config={"trust_remote_code": False})
        # Keep activations and cache values at full precision on Metal too.
        # The packed quantized weight arrays are never unpacked or rewritten.
        self.model.set_dtype(mx.float32)
        self._tied_prefill = self._supports_prefill(self.model, self.metal, qwen.MLX_LM_VERSION)
        mx.set_cache_limit(128 * 1024 * 1024)
        mx.eval(self.model.parameters())
        self.clear()

    def clear(self):
        self.scope = self.cache = None
        self.ids = ()
        self.edges = {}
        self._initial = {}

    @staticmethod
    def _label(kind, field):
        return kind + ("\n主题：" if field == "title" else "\n正文：")

    def prime(self):
        self.clear()
        # Prepare only public, fixed labels after activation by the trusted host.
        # Move one into the first request instead of copying a mutable KV array.
        # Neither template may be retained once any field has received input.
        initial = {}
        try:
            for field in ("body", "title"):
                label = self._label("工作联系函", field)
                self.ids = self.tokenizer.encode(label, add_special_tokens=False)
                if not 0 < len(self.ids) < 256:
                    continue
                self.cache = self.create(self.model)
                for layer in self.cache:
                    # The pinned MLX KVCache grows in blocks. Two 256-token
                    # reservations for six public tokens would cost 112 MiB.
                    if type(layer) is getattr(self, "_dense_kv", None) and layer.step == 256:
                        layer.step = 16
                self.step(self.ids, 8)
                self.reset_to(len(self.ids))
                initial[label] = (self.ids, self.cache, self.edges, {})
                self.clear()
            if self.metal:
                self._prime_starts(initial)
        finally:
            self.clear()
        self._initial = initial

    def _prime_starts(self, frames):
        """Bounded one-token lookahead from the two public labels alone.

        Once at opt-in, share the two labels' likely first *keys*, not
        their predictions. Keep no speculative KV branches or prompt text.
        Nothing runs on a timer or in response to marked input.
        """
        starts = {}
        for ids, _, edges, _ in frames.values():
            found = 0
            for token in _tokens(edges.get(len(ids), ())):
                key = self.tokenizer.decode([token])
                if len(key) != 1 or not HAN.fullmatch(key) or not eligible(sibling(), key):
                    continue
                starts[token] = key
                found += 1
                if found == 4:
                    break
        for label, (ids, cache, edges, saved) in frames.items():
            self.cache = cache
            def remember(token, key):
                seq = self.tokenizer.encode(label + key, add_special_tokens=False)
                if seq != list(ids) + [token]:
                    return
                self.ids, self.edges = seq, edges
                saved[token] = tuple(self.step([token], 8))
                self.reset_to(len(ids))

            for token, key in starts.items():
                remember(token, key)
            # The two labels may share a first character. Only fill unused
            # slots, never displace a single-character start. A two-Han IME
            # commit may itself be one token. Match within this label only.
            for token in _tokens(edges.get(len(ids), ())[:32]):
                if len(saved) >= 8:
                    break
                key = self.tokenizer.decode([token])
                if (len(key) == 2 and HAN.fullmatch(key) and token not in saved
                        and eligible(sibling(), key) and acceptable("", key)):
                    remember(token, key)
            self.clear()

    @staticmethod
    def _supports_prefill(model, metal, version):
        # runtime_check() and verify_model() have already checked the
        # locked runtime and model files. Other networks use their own head.
        if not (metal and version == "0.32.2"
                and type(model).__module__ == "mlx_lm.models.qwen3"
                and type(model).__name__ == "Model"):
            return False
        args = model.args
        return (args.tie_word_embeddings and args.hidden_size == 2048
                and args.num_hidden_layers == 28 and args.vocab_size == 151936
                and callable(getattr(model.model.embed_tokens, "as_linear", None)))

    def _scores(self, incoming, width):
        batch = self.mx.array([incoming])
        if width == 1 or len(incoming) < MIN_PREFILL or not self._tied_prefill:
            return self.model(batch, cache=self.cache)[0]
        # Every input token updates the KV cache. Only the final hidden
        # states need to be multiplied by the full vocabulary. Do not retry
        # on the same cache if either operation fails.
        trunk = self.model.model
        states = trunk(batch, cache=self.cache)
        return trunk.embed_tokens.as_linear(states[:, -PROJECTION_ROWS:, :])[0]

    def step(self, incoming, width):
        mx = self.mx
        scores = self._scores(incoming, width)
        if width == 1:
            # Speculative tokens may never become the committed frontier.
            return [int(mx.argmax(scores[-1]).item())]
        # A tokenizer may replace the last committed character with a
        # longer token when the next character is written. Keep the model's
        # distribution on the *near* side of that edge as well as after it.
        # Use compact scores only, never an extra copy of the model or KV.
        keep = 256
        size = min(EDGE_ROWS, len(incoming))
        rows = scores[-size:]
        ids = mx.argpartition(-rows, kth=keep-1, axis=-1)[:, :keep]
        weights = mx.take_along_axis(rows, ids, axis=-1)
        mx.eval(ids, weights)
        self._record_edges(ids.tolist(), weights.tolist())
        return list(_tokens(self.edges[len(self.ids)][:width]))

    def _record_edges(self, token_rows, score_rows):
        end = len(self.ids)
        size = len(token_rows)
        edge = {depth: row for depth, row in self.edges.items()
                if end-EDGE_ROWS < depth <= end-size}
        for depth, tokens, values in zip(range(end-size+1, end+1), token_rows, score_rows):
            edge[depth] = _ranked_tokens(tokens, values)
        self.edges = edge

    @staticmethod
    def _spelling(text):
        # The Chinese word uses 步 in both scripts. Qwen may also score
        # the Japanese form as a separate token. Fold it before deduping,
        # not in committed input, token IDs, prompt text or the KV cache.
        return text.replace("歩", "步")

    def _suggested(self, ids):
        return self._spelling(self.tokenizer.decode(ids))

    def inside_token(self, prefix, direct, stale=None):
        """Predict the unused part of a full token straddling the caret.

        Compare scores only within a single row of the current prompt.
        A word can lead only if it outranks the first token of its typed
        part. A longer alternative cannot replace a higher-ranked primary.
        """
        winners = []
        alternative = None
        for width in (1, 2):
            at = len(self.ids)-width
            scores = self.edges.get(at)
            if not scores or at < 1:
                continue
            # Each part must already be complete Han. Never join a dangling
            # byte token across a field label or guess its replacement.
            fragment = "".join(self.tokenizer.decode([t]) for t in self.ids[at:])
            if not HAN.fullmatch(fragment) or not prefix.endswith(fragment):
                continue
            # An offered 歩行 is shown as 步行. When the next key is 步,
            # compare that display spelling too, never rewrite the prompt.
            match_display = "步" in fragment
            lower = False
            for rank, candidate in enumerate(_tokens(scores)):
                # Limit extra work to the same shortlist as direct decoding.
                if (lower or width == 2) and rank >= 8:
                    break
                if candidate == self.ids[at]:
                    if width == 2 or len(fragment) < 2 or winners:
                        break
                    lower = True
                    continue
                # A replaced edit should not hold the single worker through
                # up to 256 more decodes. Live edits still see the full row.
                if stale is not None and stale():
                    return []
                word = self.tokenizer.decode([candidate])
                if not word.startswith(fragment) and not (
                        match_display and self._spelling(word).startswith(fragment)):
                    continue
                if not HAN.fullmatch(word):
                    continue
                tail = self._spelling(word[len(fragment):])
                if not acceptable(prefix, tail) or tail in winners:
                    continue
                if lower or width == 2:
                    # Check the join before the most recent character too.
                    if not acceptable(prefix[:-1], fragment[-1] + tail):
                        continue
                if lower:
                    alternative = tail
                    break
                winners.append(tail)
                if len(winners) == 2:
                    break
            if winners:
                break
        if not winners:
            if alternative and direct:
                return list(dict.fromkeys(direct[:1] + [alternative] + direct[1:]))[:MAX_OPTIONS]
            return direct
        # Preserve a direct next-token alternative when both routes exist.
        merged = winners[:1] + direct[:1] + winners[1:] + direct[1:]
        return list(dict.fromkeys(merged))[:MAX_OPTIONS]

    def reset_to(self, length):
        n = self.cache[0].offset - length
        if n < 0 or (n and self.trim(self.cache, n) != n) or any(layer.offset != length for layer in self.cache):
            self.clear()
            raise RuntimeError("cache state")

    def _options(self, prefix, top, stale):
        choices = []
        branch = None
        for rank, token in enumerate(top):
            if stale():
                return [], [], None
            text = self._suggested([token])
            # Preserve the first admissible token ID even when spellings fold
            # together. Only the top raw token may start a split character
            # when there is no complete suggestion.
            if rank == 0 and text.endswith("\ufffd"):
                branch = (token, text)
            if acceptable(prefix, text) and text not in choices:
                if not choices:
                    branch = (token, text)
                choices.append(text)
                if len(choices) == MAX_OPTIONS:
                    break
        return choices[:1], self.inside_token(prefix, choices, stale), branch

    def _probe_noun(self, token):
        """One speculative step. Do not replace the committed score rows."""
        mx = self.mx
        row = self._scores([token], 1)[-1]
        indices = mx.argpartition(-row, kth=15)[:16]
        weights = mx.take_along_axis(row, indices, axis=-1)
        mx.eval(indices, weights)
        return list(_tokens(_ranked_tokens(indices.tolist(), weights.tolist())))

    def _neutral_record(self, prefix, top, choices, stale):
        """A blocked finding may be the start of a noun, e.g. 齐备情况.

        Only retain text actually decoded from the current model. An unlikely
        stand-alone character left after filtering is not a word completion.
        Never send the intermediate assertion or reuse its KV for a later edit.
        """
        if not top or stale():
            return None
        head = self._suggested([top[0]])
        left = "".join(prefix.split())[-16:].translate(CHECK_FORMS)
        if left[-1] + head not in ("齐备", "齐備", "齐全", "齐套", "完整", "完备", "完備"):
            return None
        phrase = left + head
        if not any(m.end(1) == len(phrase) for m in RECORD_STATE.finditer(phrase)):
            return None
        if not new_finding(phrase, len(left)):
            return None
        # A direct word (including a token which crosses the caret) is cheaper
        # and more relevant than looking ahead from a different model branch.
        words = [choice for choice in choices if len(choice) > 1]
        if words:
            return words
        # Do not attach a noun ending to an already negated assertion.
        if left.endswith(("不齐", "不完")):
            return []
        nouns = []
        try:
            following = self._probe_noun(top[0])
            for token in following:
                if stale():
                    return []
                word = self._suggested([top[0], token])
                if not word.startswith(head) or word[len(head):] not in (
                        "情况", "情況", "性", "率", "与否", "與否", "要求"):
                    continue
                if word not in nouns and acceptable(prefix, word):
                    nouns.append(word)
                    if len(nouns) == MAX_OPTIONS:
                        break
        finally:
            self.reset_to(len(self.ids))
        return nouns

    def generate(self, prefix, scope, cancel, deadline, first):
        """Only committed tokens survive. Never reuse a proposed completion."""
        started = time.monotonic()
        def stale():
            return cancel.is_set() or time.monotonic() >= deadline
        initial, self._initial = self._initial, {}
        if self.scope != scope or scope is None:
            self.clear()
        # A raw one-token prompt can put almost all of its top scores on
        # incomplete bytes. A fixed document label also distinguishes a
        # heading from a paragraph, without copying any other user field.
        label = "" if scope is None else self._label(scope[1], scope[2])
        seed = initial.get(label)
        del initial
        ids = self.tokenizer.encode(label + prefix, add_special_tokens=False)
        if not 0 < len(ids) <= 256:
            self.clear()
            return [], [0, 0, 0, 0]
        kept = shared(self.ids, ids)
        if stale():
            return [], [0, 0, 0, 0]
        # A deletion or re-tokenisation may move either boundary behind
        # the saved rows. Replay from the first missing score, not the draft.
        if kept and self.edges:
            for depth in range(max(1, len(ids)-EDGE_ROWS+1), kept+1):
                if depth not in self.edges:
                    kept = depth-1
                    break
        # Only count previous input as a cache hit, never the public label.
        start = kept
        saved = None
        if kept:
            self.reset_to(kept)
        elif seed is not None and len(seed[0]) < len(ids) and ids[:len(seed[0])] == seed[0]:
            # A different tokenization across the separator requires a full run.
            # Keep the last label score row for a token spanning the next key.
            frame, self.cache, self.edges, starts = seed
            start = len(frame)
            if len(ids) == start + 1 and ids[-1] in starts and self.tokenizer.decode([ids[-1]]) == prefix:
                saved = starts[ids[-1]]
        else:
            self.cache = self.create(self.model)
            self.edges = {}
        self.ids, self.scope = ids, scope
        # Resolve against the confirmed prefix, with the same output
        # guards and token-boundary logic as every subsequent edit.
        top = saved if saved else self.step(ids[start:], 8)
        initial = time.monotonic()
        if not saved:
            self.reset_to(len(ids))
        leading, choices, branch = self._options(prefix, top, stale)
        # A public one-token precomputation is not yet committed to the KV.
        if not saved and prefix.endswith(("齐", "齊", "完")):
            neutral = self._neutral_record(prefix, top, choices, stale)
            if neutral is not None:
                choices, branch = neutral, None
        def stats():
            return [len(ids), kept, int((initial-started)*1e6), int((time.monotonic()-started)*1e6)]
        if choices and not stale():
            first(list(choices), stats())
        if saved:
            # The early reply is from this very model. Advance KV on the
            # committed token only, after letting the UI draw that reply.
            if stale():
                self.clear()
                return [], stats()
            actual = self.step(ids[start:], 8)
            self.reset_to(len(ids))
            if tuple(actual) != saved:
                self.clear()
                return [], stats()
        if stale():
            return [], stats()
        if choices[:1] != leading or branch is None:
            return choices, stats()
        # Continue the highest scoring admissible branch only. Word pieces
        # ending mid-byte are decoded together, never as replacement characters.
        token, text = branch
        generated = [token]
        extension = ""
        try:
            for _ in range(4):
                # The current joint decode was checked at the preceding step.
                if stale() or len(text) >= MAX_RUNES or not text:
                    break
                token = self.step([generated[-1]], 1)[0]
                if stale():
                    break
                generated.append(token)
                text = self._suggested(generated)
                if stale():
                    break
                if acceptable(prefix, text):
                    extension = text
                elif not text.endswith("\ufffd"):
                    # Do not leave a dangling fragment of a rejected finding.
                    if extension and HAN.fullmatch(text):
                        left = "".join(prefix.split())[-16:]
                        if new_finding((left + text).translate(CHECK_FORMS), len(left)):
                            extension = ""
                    break
        finally:
            self.reset_to(len(ids))
        if extension and extension not in choices:
            choices.append(extension)
        return choices, stats()


def serve(common, model, kinds, inp, out, idle=300):
    """A native owner holds the newest waiting edit until this slot drains."""
    jobs = queue.Queue(maxsize=1)
    lock, closed = threading.Lock(), threading.Event()
    active = None
    invalid = False

    def emit(value):
        out.write((json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
        out.flush()

    def reader():
        nonlocal active, invalid
        try:
            while not closed.is_set():
                line = inp.readline(2049)
                if not line:
                    break
                if len(line) > 2048 or not line.endswith(b"\n"):
                    raise ValueError("frame")
                data = common.strict_json(line)
                if not isinstance(data, dict):
                    raise ValueError("record")
                if set(data) == {"cancel"}:
                    ident = data["cancel"]
                    if not isinstance(ident, str) or not common.IDENTIFIER.fullmatch(ident):
                        raise ValueError("cancel")
                    with lock:
                        if active and active[0] == ident:
                            active[1].set()
                    continue
                if (set(data) != HEADER or not all(isinstance(x, str) for x in data.values())
                    or not common.IDENTIFIER.fullmatch(data["id"]) or not common.IDENTIFIER.fullmatch(data["scope"])
                    or data["kind"] not in kinds or data["field"] not in ("body", "title")
                    or not eligible(common, data["prefix"])):
                    raise ValueError("invalid")
                with lock:
                    if active:
                        raise ValueError("busy")
                    active = (data["id"], threading.Event())
                    jobs.put_nowait((data, active[1], time.monotonic() + LIFETIME))
                data = line = None
        except (ValueError, OSError, TypeError, queue.Full):
            invalid = True
        finally:
            closed.set()
            with lock:
                if active:
                    active[1].set()
            try:
                jobs.put_nowait(None)
            except queue.Full:
                pass

    try:
        emit({"ready": True})
        threading.Thread(target=reader, daemon=True).start()
        while not closed.is_set():
            try:
                job = jobs.get(timeout=min(idle, 15))
            except queue.Empty:
                model.clear()
                if idle <= 15:
                    break
                try:
                    job = jobs.get(timeout=idle-15)
                except queue.Empty:
                    break
            if not job:
                break
            data, cancel, deadline = job
            ident = data["id"]
            scope = (data["scope"], data["kind"], data["field"])

            def reply(phase, values, times):
                safe = (not cancel.is_set() and time.monotonic() < deadline)
                if closed.is_set() or (phase == "first" and not safe):
                    return
                metrics = times + [int(model.metal), int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)]
                emit(dict(id=ident, phase=phase, options=values if safe else [], timing=metrics))

            if cancel.is_set() or time.monotonic() >= deadline:
                values, times = [], [0, 0, 0, 0]
            else:
                values, times = model.generate(data["prefix"], scope, cancel, deadline,
                                               lambda v, t: reply("first", v, t))
            with lock:
                active = None
            reply("end", values, times)
            job = data = values = scope = None
    finally:
        closed.set()
        with lock:
            if active:
                active[1].set()
        model.clear()
    return int(invalid)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True, type=Path)
    args = parser.parse_args()
    out = sys.stdout.buffer
    try:
        with open(os.devnull, "w") as sink, redirect_stdout(sink), redirect_stderr(sink):
            common = sibling()
            model = Model(common, args.model_dir)
            # Prime only on explicit opt-in, never on the first keystroke.
            model.prime()
            return serve(common, model, common.catalog()["kinds"], sys.stdin.buffer, out)
    except Exception:
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
