#!/usr/bin/env python3
"""Правила въезда для паспортов из data/passports.json по таблицам английской Википедии.

    python3 tools/import_passports.py fetch ПАПКА   # скачать страницы, долго: пауза между запросами
    python3 tools/import_passports.py build ПАПКА   # собрать data/visa/wiki/*.json

Паспорта с полем file ведутся вручную, их скрипт не трогает.
Нейросеть не участвует: незнакомые формулировки скрипт перечисляет в конце, и их добавляют в RULES.
"""
import json
import re
import subprocess
import sys
import time
import urllib.parse
from collections import Counter
from datetime import date
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
WIKI = "https://en.wikipedia.org/w/index.php?action=raw&title="
SHARED = "Template:Transcluded sections for the visa articles"
AGENT = "visa-map-research/1.0"
PAUSE = 2.6

# --- Скачивание ---------------------------------------------------------------


def file_of(folder, title):
    return folder / (re.sub(r"[^\w-]+", "_", title) + ".txt")


def fetch(folder, passports):
    folder.mkdir(parents=True, exist_ok=True)
    for title in [SHARED, *(p["page"] for p in passports)]:
        path = file_of(folder, title)
        if path.exists():
            continue
        text = download(title)
        moved = re.match(r"#REDIRECT\s*\[\[([^\]|#]+)", text, re.I)
        if moved:
            text = download(moved[1])
        path.write_text(text)
        print(title, len(text), flush=True)


def download(title):
    """curl, а не urllib: он берёт прокси и сертификаты из окружения"""
    url = WIKI + urllib.parse.quote(title.replace(" ", "_"))
    for attempt in range(6):
        time.sleep(PAUSE)
        cmd = ["curl", "-sS", "-m", "40", "--compressed", "-A", AGENT, "-w", "\n%{http_code} %header{retry-after}", url]
        body, _, tail = subprocess.run(cmd, capture_output=True, text=True).stdout.rpartition("\n")
        code, *wait = tail.split() or [""]
        if code == "200":
            return body
        if code == "404":
            break
        time.sleep(int(wait[0]) if wait and wait[0].isdigit() else 15 * (attempt + 1))
    sys.exit(f"Не скачалось: {title} ({code})")


# --- Разбор вики-разметки -----------------------------------------------------

DROP = re.compile(r"\{\{\s*(?:refn|efn|cite|citation needed|cn|timatic|dead link|webarchive|better source|update inline|as of|when|clarify|dubious|failed verification|r\||sfn|rp|note)\b", re.I)
FLAG = re.compile(r"\{\{\s*(?:flag\w*|flag icon|flagicon image|noflag)\s*\|([^{}]*)\}\}([^\n|]*)", re.I)
ATTRS = r"(?:[\w-]+\s*=\s*(?:\"[^\"]*\"|[^\s|]+)\s*)+"


def strip_notes(s):
    """Убирает комментарии, сноски и служебные шаблоны вместе с вложенными"""
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>]*/>", "", s, flags=re.I)
    s = re.sub(r"<ref.*?</ref\s*>", "", s, flags=re.S | re.I)
    out, i = [], 0
    while i < len(s):
        if s[i] == "{" and DROP.match(s, i):
            depth = 0
            while i < len(s):
                if s[i : i + 2] == "{{":
                    depth, i = depth + 1, i + 2
                elif s[i : i + 2] == "}}":
                    depth, i = depth - 1, i + 2
                    if depth == 0:
                        break
                else:
                    i += 1
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


def clean(s):
    s = re.sub(r"\[\[(?:File|Image):[^\]]*\]\]", "", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[https?:\S+ ([^\]]*)\]", r"\1", s)
    s = re.sub(r"\[?https?:\S+\]?", "", s)
    s = re.sub(r"\{\{\s*sort\s*\|[^|{}]*\|([^{}]*)\}\}", r"\1", s, flags=re.I)
    s = re.sub(r"\{\{\s*(?:flag\w*|nowrap|nobr|small|abbr|lang\|\w+|yes2?|no2?|yes-no|optional)\s*\|([^|{}]*)[^{}]*\}\}", r"\1", s, flags=re.I)
    s = re.sub(r"\{\{\s*(?:USD|US\$)\s*\|([^|{}]*)[^{}]*\}\}", r"$\1", s, flags=re.I)
    s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"'''?|</?\w+\b[^>]*>", " ", s)
    s = re.sub(r'^\s*(?:style|class)\s*=\s*"[^"]*"\s*\|?', "", s)
    s = s.replace("&nbsp;", " ").replace("&ndash;", "–").replace("&amp;", "&")
    return re.sub(r"\s+", " ", s).strip()


def tidy(s):
    return re.sub(r"[\]}|\s.;]+$", "", s).strip(" *;")


def note_of(cell, shared):
    cell = re.sub(r"\{\{\s*#section-h::[^|}]*\|\s*([^{}]*?)\s*\}\}", lambda m: "\n* " + shared.get(m[1], ""), cell)
    cell = re.sub(r'^\s*(?:style|class|data-sort-value)\s*=\s*[^|\n]*\|', "", cell)  # кавычка в разметке бывает не закрыта
    parts = [tidy(clean(p)) for p in re.split(r"\n\s*[*#:]*|<br\s*/?>|(?<=\s)\*\s", cell)]
    return ". ".join(dict.fromkeys(p for p in parts if p))


def requirement_of(cell):
    """Ячейка вида {{yes2|eVisa}}: имя шаблона и текст"""
    cell = re.sub(rf"^\s*{ATTRS}\|?\s*(?=\{{\{{)", "", cell)
    m = re.match(r"\{\{\s*([^|{}]+?)\s*\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}", cell, re.S)
    if not m:
        return "", tidy(clean(cell))
    parts = [p for p in re.split(r"\|(?![^\[]*\]\])", m[2]) if not re.match(r"\s*(style|align|sortable|color|bg|class|bgcolor)\s*=", p)]
    return m[1].lower(), tidy(clean(re.sub(r"^\s*1\s*=", "", parts[-1]))) if parts else ""


def read_rows(text, shared):
    """Строки таблиц «страна» и «территория»: название, шаблон, режим, срок, примечание"""
    for table in re.findall(r"\{\|.*?\n\|\}", strip_notes(text), flags=re.S):
        head = clean(" ".join(re.findall(r"^!.*$", table, flags=re.M)[:8])).lower()
        main = re.search(r"(?:visa|entry) requirement", head) and "visitor to" not in head and re.search(r"! ?(?:[^!]*\| ?)?country", head)
        territory = not main
        if territory and not re.search(r"conditions of access|visitor to|visa required|territor", head):
            continue
        if "vaccination" in head:
            continue
        has_stay = bool(re.search(r"allowed stay|stay duration", head))
        for block in re.split(r"\n\|-[^\n]*", table):
            m = FLAG.search(block)
            if not m:
                continue
            args = [a.strip() for a in m[1].split("|") if "=" not in a]
            cells = re.split(r"\n\s*[|!](?![}|])|\|\|", block[m.start() :])[1:]
            cells = [re.sub(rf"^\s*{ATTRS}\|(?!\|)", "", c.strip()).strip() for c in cells] + ["", "", ""]
            icon, need = requirement_of(cells[0])
            stay = tidy(clean(cells[1])) if has_stay else ""
            note = note_of(cells[2 if has_stay else 1], shared)
            yield {"name": args[0] if args else "", "after": tidy(clean(m[2])), "territory": territory, "icon": icon, "need": need, "stay": stay, "note": note}


def read_list(text, shared):
    """Часть страниц даёт территории списком: * {{flag|Kosovo}} — visa free for 90 days"""
    for name, after, body in re.findall(r"^\*+\s*\{\{\s*flag\w*\s*\|([^{}|]*)[^{}]*\}\}([^\n]*?)\s(?:[–—-]|&ndash;)\s*([^\n]+)", strip_notes(text), flags=re.M | re.I):
        body = tidy(clean(body))
        need = re.search(r"visa[- ]free|visa not required|visa on arrival|visa required|e-?visa\b|id card valid|freedom of movement", body, re.I)
        if need:
            term = re.search(r"\d+[ -](?:day|week|month)s?", body, re.I)
            on_arrival = "required" in need[0] and re.search(r"payable on arrival|issued on arrival", body)
            yield {"name": name.strip(), "after": tidy(clean(after)), "territory": True, "icon": "", "need": "Visa on arrival" if on_arrival else need[0], "stay": term[0] if term else "", "note": body}


def read_shared(text):
    parts = re.split(r"^==\s*(.*?)\s*==\s*$", strip_notes(text), flags=re.M)
    return dict(zip(parts[1::2], (p.strip().lstrip("*") for p in parts[2::2])))


# --- Цвет и русский текст режима ----------------------------------------------

EVISA = r"\be-?\s?visas?\b|online visa|electronic (?:entry )?visa|\be-?voa|online entry permit"
ETA = r"\beta\b|electronic(?:al)? travel|k-?eta|eta-il|nzeta|\bevisitor|\bease\b|aevm|electronic (?:authori|system)|\bave\b|pre-?enrol|pre-?registration|border system|easy visitor|esta\b|visa waiver program"
RULES = [
    # Сначала запреты и условия, потом сочетания, потом одиночные режимы
    (r"travel (?:banned|restricted|prohibited)", "refused", "Ехать запретили власти своей страны"),
    (r"admission restrict", "refused", "Въезд ограничен"),
    (r"admission|travel illegal|entry (?:refused|banned|prohibited)|not allowed|prohibited|\bbanned\b", "refused", "Въезд закрыт"),
    (r"visa issuance suspended", "refused", "Визы не выдают"),
    (r"particular visit", "refused", "Особый порядок, обычных поездок нет"),
    (r"undefine|unknown|unclear", "none", "Режим не определён"),
    (r"home return permit", "free_movement", "Свободный въезд по разрешению для жителей Гонконга и Макао"),
    (r"^conditional visa on arrival|visa on arrival ?\(conditional", "visa_consulate", "Нужна виза, по прибытии её дают не всем"),
    (rf"conditional.*(?:{EVISA})", "visa_free", "Электронная виза, некоторым можно без визы"),
    (r"(?:not required|free|movement|waiver).*conditional|conditional visa waiver", "visa_consulate", "Нужна виза, без неё можно только при условиях"),
    (r"freedom of", "free_movement", "Свободное передвижение"),
    (r"e600|online visa required|visitor visa", "visa_consulate", "Нужна виза, заявление подают онлайн"),
    (r"partial visa restrict|visa restricted|restricted visa", "visa_strict", "Нужна виза, выдачу ограничили"),
    (rf"(?:not required|visa[- ]free)[^/]*/.*(?:{ETA})|(?:{ETA}).*/ ?visa not required", "visa_free", "Виза не нужна, но может понадобиться электронное разрешение"),
    (r"prior entry required", "visa_consulate", "Нужен предварительный въезд через Россию"),
    (r"visa not\b|^not required|visa[- ]free|visa exempt|no visa|id card valid|^unlimited stay|^indefinite|^90 days|right to (?:live|work)", "visa_free", "Виза не нужна"),
    (rf"(?:{EVISA}).*tourist card|tourist card.*(?:{EVISA})|e-tourist card", "visa_free", "Электронная виза или туристическая карта"),
    (r"tourist card", "visa_free", "Нужна туристическая карта"),
    (rf"(?:{ETA}).*on arrival", "visa_free", "Электронное разрешение или виза по прибытии"),
    (rf"(?:{EVISA}).*on arrival|on arrival.*(?:{EVISA})", "visa_free", "Электронная виза или виза по прибытии"),
    (r"free visa on arrival", "visa_free", "Бесплатная виза по прибытии"),
    (r"(?:permit|pass)\b.*on arrival|visitor'?s pass|visitor'?s permit", "visa_free", "Разрешение по прибытии"),
    (r"visa on arrival|^on arrival", "visa_free", "Виза по прибытии"),
    (rf"{EVISA}", "visa_free", "Электронная виза"),
    (rf"{ETA}", "visa_free", "Электронное разрешение на въезд"),
    (r"permi|authori[sz]ation|organized trips|restricted (?:area|zone)|access required|invitation|travel certificate|affidavit|\bttp\b|pap/rap|endorsement", "visa_consulate", "Нужно разрешение на въезд"),
    (r"v[ie]sa (?:is )?(?:req\w*|needed)|de facto|schengen visa|^visa$", "visa_consulate", "Нужна виза"),
]
# Сюда не ездят как обычный турист: нужно отдельное разрешение властей территории
CLOSED = {
    "Br. Indian Ocean Ter.": "Обычных туристических поездок нет.",
    "Fr. S. Antarctic Lands": "Обычных туристических поездок нет.",
    "Heard I. and McDonald Is.": "Обычных туристических поездок нет.",
    "Jan Mayen": "Разрешение выдаёт полиция Норвегии, обычных туристических поездок нет.",
    "S. Geo. and the Is.": "Разрешение оформляют до поездки: 110 фунтов на 72 часа, 160 фунтов на месяц.",
    "Tristan da Cunha": "Высадка только с разрешения местных властей, сбор 15–30 фунтов.",
    "Tokelau": "Разрешение оформляют заранее через представительство Токелау в Апиа.",
}
# В США действуют указы о приостановке виз, Википедия пишет о них в примечании
SUSPENDED = re.compile(r"visas? will no longer be issued|no B-?1|visitor visas are suspended|visa services .{0,60}(?:are|were|is) suspended|(?:issuance|issuing) of .{0,60}visas? .{0,40}suspended|suspended (?:the )?(?:issuance|issuing)", re.I)


UNKNOWN = []


def classify(need, icon):
    text = need.lower().replace("’", "'")
    if icon == "free" and "not required" in text:
        return "free_movement", "Свободное передвижение"
    for pattern, category, label in RULES:
        if re.search(pattern, text):
            return category, label
    UNKNOWN.append(need)
    return "none", "Режим не определён"


UNITS = {
    "day": ("день", "дня", "дней"),
    "week": ("неделя", "недели", "недель"),
    "month": ("месяц", "месяца", "месяцев"),
    "year": ("год", "года", "лет"),
}


def plural(n, unit):
    one, few, many = UNITS[unit]
    word = one if n % 10 == 1 and n % 100 != 11 else few if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else many
    return f"{n} {word}"


def stay_ru(text):
    """Срок по-русски. Незнакомую запись пропускаем: лучше без срока, чем с неверным"""
    text = re.split(r"\b(?:within|per|in any|during|out of|every|for a max)", text)[0]
    found = re.findall(r"(\d+)[\s-]*(day|dya|week|month|year)s?\b", text, re.I)
    if re.search(r"unlimited|indefinite", text, re.I):
        return "Не ограничен"
    if not found or len(found) > 2:
        return None
    terms = [plural(int(n), u.lower().replace("dya", "day")) for n, u in found]
    return " или ".join(dict.fromkeys(terms))


def is_long(text):
    return bool(re.fullmatch(r"(?:up to )?(?:unlimited|indefinite(?:ly)?|1 year|12 months|36\d days|\d{3} months|[2-9] years)", text.strip(), re.I))


HOLDERS = [
    (r"schengen", "Шенгена"), (r"\bEU\b|european union", "ЕС"), (r"\bU\.?S\.?A?\b|united states", "США"),
    (r"\bUK\b|united kingdom|great britain", "Великобритании"), (r"canad", "Канады"), (r"australia", "Австралии"),
    (r"new zealand", "Новой Зеландии"), (r"japan", "Японии"), (r"ireland", "Ирландии"), (r"korea", "Южной Кореи"),
    (r"singapore", "Сингапура"), (r"\bUAE\b|emirates", "ОАЭ"), (r"\bGCC\b|gulf cooperation", "стран Персидского залива"),
]
BENEFIT = [
    (r"visa[- ]free|without (?:a |obtaining a )?visa|(?:not|n't) (?:be )?(?:required?|need)|visa[- ]exempt|do not need|exempt", "можно без визы"),
    (r"on arrival", "визу дают по прибытии"),
    (r"e-?\s?visa|online|electronic", "можно оформить электронную визу"),
]
FACTS = [
    (r"(\d+) (day|month)s?,? (?:within|in|during|per) (?:any |each |a |every )?180", lambda m: f"{plural(int(m[1]), m[2].lower())} в течение 180 дней."),
    (r"(\d+) (day|month)s? (?:within|in|during|per) (?:any |a |one )?(?:1 )?(?:calendar )?(?:1 )?year", lambda m: f"Всего не больше {genitive(int(m[1]), m[2].lower())} за год."),
    (r"\bID card valid|ID card (?:is )?(?:accepted|sufficient)|passport not required", "Можно по внутреннему удостоверению личности."),
    (r"may apply online|applications? .{0,20}online|obtain(?:able|ed) online|online visa eligible|smart service", "Заявление можно подать онлайн."),
    (r"must (?:arrive|enter)[^.]* via|only (?:at|via|through) |available (?:only )?at [A-Z]|not available at all entry", "Действует не во всех пунктах въезда."),
    (r"vaccination or prophylaxis|yellow fever", "Нужен международный сертификат о прививках."),
    (r"extend(?:able|ed)|extension", "Срок можно продлить."),
    (r"stamps? .{0,40}israel|israeli (?:visa|stamp)|issued by israel", "С отметками Израиля в паспорте могут не впустить."),
    (r"jeju", "На остров Чеджу правила мягче."),
    (r"ph[uú] qu[oố]c", "На остров Фукуок пускают без визы на 30 дней."),
    (r"tour (?:group|operator)|organi[sz]ed (?:tour|group)|travel agency", "Есть отдельные правила для поездок с туром."),
    (r"visa[- ]free until|until (?:the end of|\d+ \w+|\w+ \d+,?) 202\d", "Правило временное, перед поездкой уточните, действует ли оно."),
]


TERM_FACTS = 2  # первые правила говорят о сроке


def genitive(n, unit):
    return f"{n} {({'day': 'дня', 'month': 'месяца'} if n % 10 == 1 and n % 100 != 11 else {'day': 'дней', 'month': 'месяцев'})[unit]}"


def explain(note, needs_visa, visa_free):
    """Короткие русские пояснения по известным оборотам. Остальное остаётся в note на английском"""
    out = []
    for part in re.split(r"(?<=[a-z)\d])\. |; ", note) if needs_visa else []:
        if not re.search(r"\b(?:hold|valid|issued by|resident|residence)", part, re.I) or "stamp" in part:
            continue
        who = [ru for rx, ru in HOLDERS if re.search(rx, part, re.I if rx not in (r"\bEU\b|european union",) else 0)]
        what = next((ru for rx, ru in BENEFIT if re.search(rx, part, re.I)), None)
        if who and what:
            kind = "визой или ВНЖ" if re.search(r"visa", part, re.I) and re.search(r"residen|green card", part, re.I) else "ВНЖ" if re.search(r"residen|green card", part, re.I) and not re.search(r"valid (?:\w+[ -]){0,3}visa|holders? of (?:an? )?(?:\w+[ -]){0,4}visa", part, re.I) else "визой"
            out.append(f"С действующ{'им' if kind == 'ВНЖ' else 'ей'} {kind} {', '.join(who[:5])}{' и других стран' if len(who) > 5 else ''} {what}, условия в примечании.")
            break
    if visa_free:
        note = ". ".join(p for p in note.split(". ") if not re.search(r"e-?visa|visa on arrival|visa holders", p, re.I))
    # Срок из оговорки про чужую визу или ВНЖ к самому паспорту не относится
    own = "" if needs_visa else ". ".join(p for p in note.split(". ") if not re.search(r"holders? of|residen|valid (?:\w+ ){0,2}visa", p, re.I))
    for i, (rx, text) in enumerate(FACTS):
        m = re.search(rx, own if i < TERM_FACTS else note, re.I)
        if m:
            out.append(text(m) if callable(text) else text)
    return " ".join(dict.fromkeys(out[:4])) or None


# --- Места --------------------------------------------------------------------

NAMES = {
    "People's Republic of China": "China", "Federated States of Micronesia": "Micronesia", "The Bahamas": "Bahamas", "The Gambia": "Gambia", "Curacao": "Curaçao",
    "Faroe Islands": "Faeroe Is.", "French Polynesia": "Fr. Polynesia", "Saint Pierre and Miquelon": "St. Pierre and Miquelon",
    "Cook Islands": "Cook Is.", "British Virgin Islands": "British Virgin Is.", "Cayman Islands": "Cayman Is.",
    "Northern Mariana Islands": "N. Mariana Is.", "Macau": "Macao", "Wallis and Futuna": "Wallis and Futuna Is.",
    "U.S. Virgin Islands": "U.S. Virgin Is.", "US Virgin Islands": "U.S. Virgin Is.", "Falkland Islands": "Falkland Is.",
    "Falkland Islands (Malvinas)": "Falkland Is.", "British Indian Ocean Territory": "Br. Indian Ocean Ter.", "Pitcairn Islands": "Pitcairn Is.",
    "Turks and Caicos Islands": "Turks and Caicos Is.", "Turks and Caicos": "Turks and Caicos Is.",
    "South Georgia and the South Sandwich Islands": "S. Geo. and the Is.", "Saint Barthélemy": "St-Barthélemy", "Saint Martin": "St-Martin",
    "Saint-Martin": "St-Martin", "Bonaire": "Caribbean Netherlands", "North Cyprus": "Northern Cyprus", "Taiwan (Republic of China)": "Taiwan",
    "State of Palestine": "Palestine", "Christmas Island": "Indian Ocean Ter.", "Heard Island and McDonald Islands": "Heard I. and McDonald Is.",
    "French Southern and Antarctic Lands": "Fr. S. Antarctic Lands", "Svalbard": "Svalbard",
}
# Строка с флагом страны, но о её территории
PARTS = [
    (r"French West Indies", ["Guadeloupe", "Martinique", "St-Barthélemy", "St-Martin"]), (r"Caribbean Netherlands", ["Caribbean Netherlands"]),
    (r"Jan Mayen", ["Jan Mayen"]), (r"Svalbard", ["Svalbard"]), (r"Collectivity of Saint Martin", ["St-Martin"]), (r"French Guiana", ["French Guiana"]),
]
FRENCH_REGIONS = {"French Guiana", "Guadeloupe", "Martinique", "Mayotte", "Réunion"}
MICROSTATES = {"Andorra": "France", "Monaco": "France", "San Marino": "Italy", "Vatican City": "Italy"}
VIA_SCHENGEN = "Своей визы нет, но попасть можно только через страны Шенгена, а туда нужна виза."
HOST_ONLY = "Отдельной строки в источнике нет, правило выведено по стране-хозяйке"
EASY = ("free_movement", "visa_free", "home")
MFA_UA = {"title": "МИД Украины о поездках в Крым", "url": "https://mfa.gov.ua/en/news/1580-shhodo-pojizdok-na-teritoriju-avtonomnoji-respubliki-krim-ta-msevastopoly"}


def places_of(row, known):
    for pattern, names in PARTS:
        if re.search(pattern, f"{row['name']} {row['after']}", re.I):
            return names
    name = NAMES.get(row["name"], row["name"])
    # «Россия, закрытые города» и похожие строки описывают часть страны, а не страну
    if name not in known or (row["territory"] and known[name]["kind"] == "country" and not known[name].get("recognition")):
        return []
    return [name]


REFUSED_WHY = {
    "Ехать запретили власти своей страны": "Запрет ввела страна паспорта, а не страна назначения.",
    "Въезд закрыт": "С этим паспортом не впускают. Если есть исключения, они в примечании.",
    "Въезд ограничен": "Обычного туриста с этим паспортом не впускают. Исключения, если они есть, в примечании.",
    "Визы не выдают": "Выдачу виз приостановили.",
    "Особый порядок, обычных поездок нет": "Поездки возможны только с разрешения властей обеих стран.",
}


def rule_of(row, name):
    text = " ".join(filter(None, [row["need"], row["stay"] if not re.match(r"\d", row["stay"]) else ""]))
    if not row["need"]:
        return None  # режим в таблице не указан, не угадываем
    category, label = classify(row["need"], row["icon"])
    note = "" if row["note"].lower() in ("", "special permit required", "undefined visa regime in the western sahara controlled territory") else row["note"]
    term = row["stay"] or (note if row["territory"] and re.match(r"(?:up to )?\d+ (?:day|month|week)", note, re.I) else "")
    stay = stay_ru(term.split(". ")[0][:60])
    # Визы других стран важны, когда своя нужна; правила электронной визы не касаются безвиза; срок шенгена не касается тех, кому нужна виза
    explanation = explain(note, needs_visa=category in ("visa_consulate", "visa_strict"), visa_free=label == "Виза не нужна")
    if label == "Виза не нужна" and is_long(row["stay"]):
        category = "free_movement"
    if category in ("visa_consulate", "visa_strict") and SUSPENDED.search(note):
        category, label, stay = "refused", "Туристические визы не выдают", None
        explanation = "Выдачу обычных туристических виз приостановили, исключений мало."
    if name in CLOSED and category != "free_movement":
        category, label, stay, explanation = "refused", "Нужно специальное разрешение", None, CLOSED[name]
    if label == "Въезд ограничен" and re.search(r"must hold a valid visa|documents required", note):
        category, label, explanation = "visa_strict", "Нужна виза, въезд ограничен", "Визу дают с дополнительными документами, список в примечании."
    explanation = REFUSED_WHY.get(label, explanation)
    if category not in ("visa_free", "free_movement") or (label == "Свободное передвижение" and stay != "Не ограничен"):
        stay = None
    if re.sub(r"\W", "", note).lower() == re.sub(r"\W", "", row["stay"] or term).lower():
        note = ""
    rule = {"country": name, "category": category, "requirement": label, "requirement_source": row["need"], "stay": stay, "explanation": explanation, "note": note[:600] + ("…" if len(note) > 600 else "")}
    return {k: v for k, v in rule.items() if v}


def derive(name, own, rules, places):
    """Места, которых нет в таблице паспорта"""
    host = next((c for c, p in places.items() if p["name"] == places[name].get("territory_of")), None)
    rule = {"country": name, "status": HOST_ONLY}
    if name == "Crimea":
        return {"country": name, "category": "refused", "requirement": "Въезд иностранцам закрыт" if own != "Ukraine" else "Обычных поездок нет", "explanation": "С 2014 года полуостров контролирует Россия, международно он признан частью Украины. Украина разрешает въезд только с материка по специальному разрешению, а во время военного положения только с украинскими документами. Въезд со стороны России она считает незаконным.", "sources": [MFA_UA], "status": "По сообщениям МИД Украины"}
    if name == "Siachen Glacier":
        return {"country": name, "category": "none", "requirement": "Режим не определён", "explanation": "Спорная зона между Индией и Пакистаном, в источнике её нет.", "status": "В источнике этого места нет"}
    if name in CLOSED:
        return rule | {"category": "refused", "requirement": "Нужно специальное разрешение", "explanation": CLOSED[name]}
    if not host:
        return {"country": name, "category": "none", "requirement": "Режим не определён", "explanation": "Визовый режим на этой территории не определён." if name == "Sahrawi Arab Democratic Republic" else "На странице источника этого места нет.", "status": "В источнике этого места нет"}
    base = rules[host]
    if host == own:
        return rule | {"category": "free_movement", "requirement": "Виза не нужна", "explanation": "Территория вашей страны."}
    if base["category"] == "free_movement" and host == "France" and name not in FRENCH_REGIONS:
        return rule | {"category": "visa_free", "requirement": "Виза не нужна", "explanation": "Свободное передвижение действует только в регионах Франции, сюда едут как турист. Срок в источнике не указан."}
    copy = {k: base[k] for k in ("category", "requirement", "stay") if k in base}
    return rule | copy | {"explanation": f"Действуют правила страны-хозяйки: {places[host]['name']}."}


def adjust(rules, own):
    """Правила карты, которые не видны из одной строки таблицы. Описаны в заметке «Карта виз — правила»"""
    # Часть страниц пишет про Крым «как в Россию». Правила Украины строже, берём их для всех
    rules["Crimea"] = derive("Crimea", own, rules, {"Crimea": {"name": "Крым"}})
    for small, gate in MICROSTATES.items():
        r, g = rules[small], rules[gate]
        if small != own and r["category"] in EASY and g["category"] not in EASY:
            r.update(category=g["category"], requirement="Виза не нужна, но добраться можно только с шенгеном" if g["category"] != "refused" else g["requirement"], explanation=VIA_SCHENGEN)
            r.pop("stay", None)
    way = rules["Norway"]
    if own != "Norway":
        easy = way["category"] in EASY
        rules["Svalbard"] = {"country": "Svalbard", "category": "free_movement" if easy else way["category"], "requirement": "Виза не нужна" if easy else "Виза не нужна, но добраться можно только через Норвегию", "stay": "Не ограничен", "explanation": "По Договору о Шпицбергене визу не спрашивают ни у кого." + ("" if easy else " Обычные рейсы идут через Норвегию, туда нужна виза с двумя въездами."), "status": HOST_ONLY}
    # С 15.07.2026 Гибралтар применяет шенгенские правила, строки в таблицах ещё старые
    if own != "United Kingdom":
        spain = rules["Spain"]
        easy = spain["category"] in EASY
        rules["Gibraltar"] = {"country": "Gibraltar", "category": "visa_free" if easy else spain["category"], "requirement": "Виза не нужна" if easy else "Нужна шенгенская виза", "explanation": "С 15.07.2026 Гибралтар применяет шенгенские правила краткосрочных поездок." + ("" if easy else " Виза Великобритании не подходит."), "status": "По открытым источникам, с официальным сайтом не сверено"}
    north = rules["North Korea"]
    if north["category"] == "visa_consulate":
        north.update(category="refused", requirement="Нужна виза, только с организованным туром", explanation="Поездки только в составе тура с государственным гидом.")
    south = rules["South Ossetia"]
    if own != "Russia" and south["category"] == "visa_free" and rules["Russia"]["category"] not in EASY[:1]:
        south.update(category="visa_consulate", requirement="Виза не нужна, но нужна многократная виза России", explanation="Попасть можно через Россию: нужны право на повторный въезд туда и уведомление за три дня.")
        south.pop("stay", None)
    russia = rules["Russia"]
    if russia["requirement"] == "Электронная виза" and russia.get("stay") == "16 дней":
        russia.update(stay="30 дней", explanation="Одна поездка. В таблице указаны старые 16 дней, срок увеличили 23.08.2025.")
        russia["sources"] = [{"title": "Википедия, визовая политика России", "url": "https://en.wikipedia.org/wiki/Visa_policy_of_Russia"}]
    ukraine = rules["Ukraine"]
    if own != "Ukraine":
        ukraine["explanation"] = " ".join(filter(None, [ukraine.get("explanation"), "Правила указаны без учёта военного положения, перед поездкой уточните."]))


def build(folder, passports):
    places = {p["country"]: p for p in json.loads((DATA / "places.json").read_text())}
    shared = read_shared(file_of(folder, SHARED).read_text())
    out = DATA / "visa" / "wiki"
    out.mkdir(exist_ok=True)
    problems = []
    for p in passports:
        path = file_of(folder, p["page"])
        checked = date.fromtimestamp(path.stat().st_mtime).isoformat()
        own, rules = p["country"], {}
        text = path.read_text()
        for row in [*read_rows(text, shared), *read_list(text, shared)]:
            for name in places_of(row, places):
                rule = rule_of(row, name)
                if rule and name not in rules:
                    rules[name] = rule
        rules[own] = {"country": own, "category": "home", "requirement": "Виза не нужна", "explanation": "Это страна вашего гражданства.", "status": ""}
        if own == "Hong Kong":
            rules["China"] = {"country": "China", "category": "free_movement", "requirement": "Свободный въезд по разрешению для жителей Гонконга и Макао", "explanation": "Китайские граждане из Гонконга въезжают по особому разрешению, а не по паспорту."}
        lost = [c for c, x in places.items() if x["kind"] == "country" and not x.get("recognition") and c not in rules]
        for c in lost:
            rules[c] = {"country": c, "category": "none", "requirement": "Режим не определён", "explanation": "В таблице источника этой страны нет.", "status": "В источнике этого места нет"}
        if lost:
            problems.append(f"{p['id']}: нет стран {lost}")
        for c in places:
            if c not in rules:
                rules[c] = derive(c, own, rules, places)
        adjust(rules, own)
        page = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(p["page"].replace(" ", "_"))
        source = {"title": "Википедия, таблица виз", "url": page}
        for r in rules.values():
            if "sources" in r and r["country"] != "Crimea":
                r["sources"] = [source, *r["sources"]]
        meta = {"retrieved_at": checked, "source": page, "defaults": {"sources": [source], "checked": checked, "status": "По Википедии, с официальным сайтом не сверено"}}
        lines = ",\n".join(" " + json.dumps(rules[c], ensure_ascii=False) for c in places)
        (out / f"{p['id']}.json").write_text(f'{{"_meta": {json.dumps(meta, ensure_ascii=False)},\n"entries": [\n{lines}\n]}}\n')
        print(p["id"], p["name"], dict(Counter(r["category"] for r in rules.values())))
    print("\n".join(problems) or "Все страны на месте")
    if UNKNOWN:
        sys.exit(f"Неизвестные режимы, добавьте их в RULES: {Counter(UNKNOWN)}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("fetch", "build"):
        sys.exit(__doc__)
    todo = [p for p in json.loads((DATA / "passports.json").read_text()) if "page" in p]
    {"fetch": fetch, "build": build}[sys.argv[1]](Path(sys.argv[2]), todo)
