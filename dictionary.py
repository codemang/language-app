#!/usr/bin/env python3
"""Spanish verb dictionary for the app: every verb in Wiktionary with its English
meanings and full conjugation tables, ranked by how common it is.

Sources (downloaded once into models/wiktionary_es/, not in git):
  verbs.jsonl  Wiktionary's Spanish verbs, extracted by kaikki.org (CC BY-SA / GFDL)
               https://kaikki.org/dictionary/Spanish/pos-verb/kaikki.org-dictionary-Spanish-by-pos-verb.jsonl
  es_50k.txt   word counts from film subtitles (FrequencyWords, OpenSubtitles 2018, CC BY-SA)
               https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt

Output (generated, not in git):
  web/dict/index.json      search index for the phone: {"verbs": [[verb, short English, irregular 0/1], ...]}
                           most common first
  web/dict/v/<verb>.json   one verb: {verb, en: [meanings], ger, pp, irregular,
                           tenses: [{id, mood, label, forms: [[text, irregular 0/1] x 6]}]}
                           Six slots: yo, tú, él/ella/usted, nosotros, vosotros, ellos/ellas/ustedes
                           (commands: tú, usted, nosotros, vosotros, ustedes; yo is null)

  python dictionary.py
"""

import json
import re
import shutil
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "models" / "wiktionary_es"
OUT = ROOT / "web" / "dict"

# Simple tenses: id, mood, label, the Wiktionary tags that pick them out
SIMPLE = [
    ("pres", "Indicative", "Present", {"indicative", "present"}),
    ("pret", "Indicative", "Preterite", {"indicative", "preterite"}),
    ("impf", "Indicative", "Imperfect", {"indicative", "imperfect"}),
    ("fut", "Indicative", "Future", {"indicative", "future"}),
    ("cond", "Indicative", "Conditional", {"conditional"}),
    ("spres", "Subjunctive", "Present", {"subjunctive", "present"}),
    ("simpf", "Subjunctive", "Imperfect (-ra)", {"subjunctive", "imperfect"}),
    ("simpf2", "Subjunctive", "Imperfect (-se)", {"subjunctive", "imperfect", "imperfect-se"}),
    ("sfut", "Subjunctive", "Future (rare)", {"subjunctive", "future"}),
    ("imp", "Imperative", "Affirmative", {"imperative"}),
    ("impneg", "Imperative", "Negative", {"imperative", "negative"}),
]
# Compound tenses: haber in a simple tense + past participle
COMPOUND = [
    ("perf", "Indicative", "Present perfect", "pres"),
    ("plup", "Indicative", "Past perfect", "impf"),
    ("futp", "Indicative", "Future perfect", "fut"),
    ("condp", "Indicative", "Conditional perfect", "cond"),
    ("pretp", "Indicative", "Preterite perfect (rare)", "pret"),
    ("sperf", "Subjunctive", "Present perfect", "spres"),
    ("splup", "Subjunctive", "Past perfect", "simpf"),
]
ORDER = ["pres", "pret", "impf", "fut", "cond", "perf", "plup", "futp", "condp", "pretp",
         "spres", "simpf", "simpf2", "sfut", "sperf", "splup", "imp", "impneg"]
SKIP_SENSE = {"obsolete", "archaic", "form-of", "alt-of", "misspelling"}
# Meanings of the -se verb: Wiktionary tags them "reflexive" or "pronominal" (sentarse: to sit down)
REFL_TAGS = {"reflexive", "pronominal"}
# Niche meanings go after the everyday ones (so sentarse isn't "to leave a mark on the skin")
NICHE_TAGS = {"colloquial", "vulgar", "slang", "rare", "uncommon", "dated", "figuratively", "idiomatic",
              "derogatory", "humorous", "literary", "euphemistic", "offensive", "jargon", "poetic"}
# A gloss can cover both: "(transitive) to put ..., (reflexive) to become, to get"
INLINE_TAG = re.compile(r"\((transitive|intransitive|reflexive|pronominal|ditransitive)\)\s*")

# Regular endings, to spot irregular forms
REG = {
    "ar": {"pres": "o as a amos áis an", "pret": "é aste ó amos asteis aron", "impf": "aba abas aba ábamos abais aban",
           "spres": "e es e emos éis en", "simpf": "ara aras ara áramos arais aran",
           "simpf2": "ase ases ase ásemos aseis asen", "sfut": "are ares are áremos areis aren",
           "imp": "- a e emos ad en", "impneg": "- es e emos éis en"},
    "er": {"pres": "o es e emos éis en", "pret": "í iste ió imos isteis ieron", "impf": "ía ías ía íamos íais ían",
           "spres": "a as a amos áis an", "simpf": "iera ieras iera iéramos ierais ieran",
           "simpf2": "iese ieses iese iésemos ieseis iesen", "sfut": "iere ieres iere iéremos iereis ieren",
           "imp": "- e a amos ed an", "impneg": "- as a amos áis an"},
    "ir": {"pres": "o es e imos ís en", "pret": "í iste ió imos isteis ieron", "impf": "ía ías ía íamos íais ían",
           "spres": "a as a amos áis an", "simpf": "iera ieras iera iéramos ierais ieran",
           "simpf2": "iese ieses iese iésemos ieseis iesen", "sfut": "iere ieres iere iéremos iereis ieren",
           "imp": "- e a amos id an", "impneg": "- as a amos áis an"},
}
FUT = "é ás á emos éis án".split()
COND = "ía ías ía íamos íais ían".split()


def slot(tags, tense):
    """Which of the six slots a form fills, or None."""
    if "vos-form" in tags:
        return None
    if tense in ("imp", "impneg"):
        if "formal" in tags:  # usted / ustedes (tagged second-person too, in the forms with a pronoun)
            return 2 if "singular" in tags else 5 if "plural" in tags else None
        if "first-person" in tags and "plural" in tags:
            return 3
        if "second-person" in tags and "singular" in tags:
            return 1
        if "second-person" in tags and "plural" in tags:
            return 4
        return None
    person = 0 if "first-person" in tags else 1 if "second-person" in tags else 2 if "third-person" in tags else None
    if person is None:
        return None
    if "plural" in tags:
        return person + 3
    return person if "singular" in tags else None


def tense_of(tags):
    for tid, _, _, need in sorted(SIMPLE, key=lambda t: -len(t[3])):  # most specific first
        if not need <= tags:
            continue
        if tid == "imp" and "negative" in tags:
            continue
        if tid == "simpf" and "imperfect-se" in tags:
            continue
        if tid in ("pres", "fut", "impf") and "subjunctive" in tags:
            continue
        return tid
    return None


def regular(verb, tid, i):
    """The regular form for slot i, or None if we can't tell (irregular infinitive shape)."""
    base = verb[:-2] if not verb.endswith("se") else verb[:-4]
    inf = verb if not verb.endswith("se") else verb[:-2]
    ending = inf[-2:].replace("í", "i")
    if ending not in REG:
        return None
    if tid == "fut":
        return inf + FUT[i]
    if tid == "cond":
        return inf + COND[i]
    ends = REG[ending][tid].split()
    if tid in ("imp", "impneg"):
        ends = ends  # index 0 is "-" (no yo)
    e = ends[i]
    return None if e == "-" else base + e


def nonfinite_irr(inf, ger, pp):
    """(gerund irregular, participle irregular): durmiendo, escrito, dicho; leyendo too
    (a spelling change, counted like llegué)."""
    end = inf[-2:].replace("í", "i")
    if end not in ("ar", "er", "ir"):
        return False, False
    stem = inf[:-2]
    reg_ger, reg_pp = stem + ("ando" if end == "ar" else "iendo"), stem + ("ado" if end == "ar" else "ido")
    return bool(ger) and ger != reg_ger, bool(pp) and pp != reg_pp


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def split_gloss(g, refl):
    """[(is -se meaning, text)] for a gloss; "(transitive) to put, (reflexive) to become" gives both."""
    parts = INLINE_TAG.split(g)
    if len(parts) < 3 or parts[0].strip():
        return [(refl, g)]
    return [(t in ("reflexive", "pronominal"), text.strip().rstrip(",;").strip())
            for t, text in zip(parts[1::2], parts[2::2]) if text.strip()]


def clean_gloss(g):
    g = re.sub(r"\s+", " ", g).strip()
    return g[:1].lower() + g[1:] if g[:2] != "I " else g


def main():
    freq = {}
    for line in (SRC / "es_50k.txt").read_text(encoding="utf-8").splitlines():
        w, _, n = line.partition(" ")
        if n.isdigit():
            freq[w] = int(n)

    verbs = {}
    refl_of = set()  # base verbs with a "-se" entry pointing at them (levantarse -> levantar)
    with open(SRC / "verbs.jsonl", encoding="utf-8") as f:
        for line in f:
            e = json.loads(line)
            word = e.get("word", "")
            if word.endswith("se") and e.get("lang_code") == "es":
                for s in e.get("senses", []):
                    if "reflexive" in s.get("tags", []):
                        for fo in s.get("form_of") or []:
                            if fo.get("word") == word[:-2]:
                                refl_of.add(word[:-2])
            if e.get("lang_code") != "es" or not re.fullmatch(r"[a-záéíóúüñ]+(se)?", word) or not re.search(r"[aeií]r(se)?$", word):
                continue
            forms = [x for x in e.get("forms", []) if x.get("source") == "conjugation"]
            senses = [s for s in e.get("senses", []) if not (set(s.get("tags", [])) & SKIP_SENSE)
                      and not s.get("form_of") and not s.get("alt_of") and s.get("glosses")]
            if not senses:
                continue
            v = verbs.setdefault(word, {"en": [], "refl": [], "forms": None})
            for s in senses:
                tags = set(s.get("tags", []))
                # regional (capitalized tags: Spain, Mexico...) or colloquial etc.: listed last
                niche = bool(tags & NICHE_TAGS) or any(t[:1].isupper() for t in tags)
                for refl, g in split_gloss(s["glosses"][-1], bool(tags & REFL_TAGS)):
                    g = clean_gloss(g)
                    bucket = v["refl"] if refl else v["en"]
                    if g and g not in [x for _, x in bucket]:
                        bucket.append((niche, g))
            if forms and v["forms"] is None:
                v["forms"] = forms
    for v in verbs.values():  # everyday meanings first, otherwise in Wiktionary's order
        v["en"] = [g for _, g in sorted(v["en"], key=lambda x: x[0])]
        v["refl"] = [g for _, g in sorted(v["refl"], key=lambda x: x[0])]
    print(f"{len(verbs)} verbs with meanings, {sum(1 for v in verbs.values() if v['forms'])} with tables", file=sys.stderr)

    built = {}
    for word, v in verbs.items():
        if not v["forms"]:
            continue
        t = {tid: [None] * 6 for tid, *_ in SIMPLE}
        ger = pp = None
        for x in v["forms"]:
            tags, text = set(x.get("tags", [])), x.get("form", "").strip()
            if not text or text == "-" or "table-tags" in tags or "inflection-template" in tags:
                continue
            if "gerund" in tags and not ger:
                ger = text
            if "participle" in tags and "past" in tags and ("masculine" in tags or not pp) and "plural" not in tags and "feminine" not in tags:
                pp = pp or text
            tid = tense_of(tags)
            if tid is None:
                continue
            i = slot(tags, tid)
            if i is not None and t[tid][i] is None:
                t[tid][i] = text
        if not t["pres"][0] and not t["pres"][2]:
            continue
        built[word] = {"en": (v["en"] or v["refl"])[:10], "ger": ger, "pp": pp, "t": t}  # reír: only reflexive meanings
    print(f"{len(built)} verbs with a usable table", file=sys.stderr)

    # Reflexive verbs Wiktionary keeps under the base verb: levantarse from levantar
    # (its "reflexive" meanings, "me levanto", and its commands with the pronoun attached).
    PRON = ["me", "te", "se", "nos", "os", "se"]
    made = 0
    for word, v in verbs.items():
        if word not in built or word.endswith("se") or (word + "se") in built:
            continue
        if not v["refl"] and word not in refl_of:
            continue
        b = built[word]
        t = {tid: [f"{PRON[i]} {x}" if x else None for i, x in enumerate(row)] for tid, row in b["t"].items()}
        # commands: the form with its own pronoun on the end (levántate, levántese, levantémonos, levantaos, levántense)
        want = {1: ("te", "object-second-person", "object-singular"), 2: ("se", "object-third-person", "object-singular"),
                3: ("nos", "object-first-person", "object-plural"), 4: ("os", "object-second-person", "object-plural"),
                5: ("se", "object-third-person", "object-plural")}
        imp = [None] * 6
        for x in v["forms"]:
            tags = set(x.get("tags", []))
            if not {"combined-form", "imperative", "accusative"} <= tags or "with-vos" in tags:
                continue
            i = slot(tags - {"object-first-person", "object-second-person", "object-third-person"}, "imp")
            if i is None or imp[i]:
                continue
            clitic, person, number = want[i]
            if person in tags and number in tags and x["form"].endswith(clitic) and x["form"] != "-":
                imp[i] = x["form"]
        t["imp"] = imp
        t["impneg"] = [f"{PRON[i]} {x}" if x else None for i, x in enumerate(b["t"]["impneg"])]
        ger = b["ger"]
        if ger:
            ger = re.sub(r"(a|ie|ye)(ndo)$", lambda m: {"a": "á", "ie": "ié", "ye": "yé"}[m.group(1)] + m.group(2), ger) + "se"
        en = v["refl"] or [f"reflexive of {word}"] + v["en"][:2]
        built[word + "se"] = {"en": en[:10], "ger": ger, "pp": b["pp"], "t": t, "base": word}
        made += 1
    print(f"{made} reflexive verbs made from their base verb", file=sys.stderr)

    haber = built.get("haber")
    if not haber:
        sys.exit("haber is missing: can't build compound tenses")

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "v").mkdir(parents=True)
    index = []
    for word, b in built.items():
        reflexive = word.endswith("se")
        tenses, irregular = [], False
        # gerund and participle: irregular when not stem + ando/iendo, ado/ido
        # (reflexive: the base verb's, levantándose -> levantando)
        inf = word[:-2] if reflexive else word
        ger_irr, pp_irr = nonfinite_irr(inf, (built.get(inf) or b)["ger"] if reflexive else b["ger"], b["pp"])
        irregular = ger_irr or pp_irr
        simple = {tid: (mood, label) for tid, mood, label, _ in SIMPLE}
        compound = {tid: (mood, label, aux) for tid, mood, label, aux in COMPOUND}
        for tid in ORDER:
            if tid in simple:
                mood, label = simple[tid]
                row = []
                for i, form in enumerate(b["t"][tid]):
                    if form is None:
                        row.append(None)
                        continue
                    reg = regular(word, tid, i)
                    last = form.split()[-1]  # reflexive: "me levanto" -> compare "levanto"
                    irr = int(bool(reg) and last != reg)
                    if tid == "imp" and reflexive:
                        # vístete: the pronoun is attached (and an accent added), so it's
                        # irregular when the base verb's command is (viste)
                        base = built.get(b.get("base") or word[:-2])
                        bform, breg = (base["t"]["imp"][i], regular(word[:-2], tid, i)) if base else (None, None)
                        irr = int(bool(bform and breg) and bform != breg)
                    if tid != "sfut" and irr:
                        irregular = True
                    row.append([form, irr])
            else:
                mood, label, aux = compound[tid]
                if not b["pp"]:
                    continue
                pron = ["me", "te", "se", "nos", "os", "se"]
                row = [[(f"{pron[i]} " if reflexive else "") + f"{haber['t'][aux][i]} {b['pp']}", int(pp_irr)] if haber["t"][aux][i] else None
                       for i in range(6)]
            if any(row):
                if tid == "impneg":
                    row = [[("no " + r[0]) if not r[0].startswith("no ") else r[0], r[1]] if r else None for r in row]
                tenses.append({"id": tid, "mood": mood, "label": label, "forms": row})
        out = {"verb": word, "en": b["en"], "ger": b["ger"], "pp": b["pp"], "irregular": bool(irregular), "tenses": tenses}
        if ger_irr:
            out["ger_irr"] = True
        if pp_irr:
            out["pp_irr"] = True
        if b.get("base"):
            out["base"] = b["base"]
        (OUT / "v" / f"{word}.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
        # how common: every distinct form's count, minus the biggest one (so "para" doesn't make
        # parar common, nor "como" comer)
        # A form that is also a common other word ("una" for unir, "como" for comer) mustn't
        # make the verb look common: each form counts at most 5x the infinitive (min 3000).
        inf_n = freq.get(word, 0)
        cap = max(3000, inf_n * 5)
        counts = sorted({f.split()[-1]: min(cap, freq.get(f.split()[-1], 0)) for tt in b["t"].values() for f in tt if f}.values(), reverse=True)
        score = sum(counts[1:]) + inf_n * 3
        if b.get("base"):  # reflexive made from its base: its own forms, plus a share of the base's
            own = sum(freq.get(f, 0) for f in [word, b["ger"]] + b["t"]["imp"] if f)
            score = own * 3 + score * 0.3
        # up to ~90 characters of meanings, cut between meanings (never mid-word)
        short = ""
        # the list drops notes in brackets, so more meanings fit ("to turn out, become, go (usually...)"),
        # and then repeats ("to be (location); to be (temporary)")
        pieces = []
        for g in b["en"][:6]:
            for piece in (re.sub(r"\s*\([^()]*\)", "", g).strip().rstrip(".") or g).split("; "):
                if piece and piece not in pieces:
                    pieces.append(piece)
        for g in pieces:
            if short and len(short) + 2 + len(g) > 90:
                break
            short = f"{short}; {g}" if short else g
        if len(short) > 90:
            short = short[:90].rsplit(" ", 1)[0].rstrip(",;") + "…"
        index.append((score, word, short, int(irregular)))
    index.sort(key=lambda x: (-x[0], x[1]))
    (OUT / "index.json").write_text(json.dumps({"verbs": [[w, en, irr] for _, w, en, irr in index]},
                                               ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {len(index)} verbs to {OUT}", file=sys.stderr)
    print("top 40:", " ".join(w for _, w, _, _ in index[:40]), file=sys.stderr)


if __name__ == "__main__":
    main()
