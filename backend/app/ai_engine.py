"""
SURAKSHA Prototype AI Engine
---------------------------
Transparent, deterministic rule-based prototype AI engine.
When no external LLM credentials are configured, all outputs are explicitly
labelled as Prototype Rule-Based AI and include human-readable reasoning.
AI assists decision-making only and never independently issues official alerts.
"""

import math
import os
import json
from typing import Dict, List, Any, Tuple


def is_external_ai_configured() -> bool:
    return bool(os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY"))


CATEGORY_KEYWORDS: Dict[str, List[str]] = {
    "Flood": [
        "flood", "waterlogging", "water", "submerged", "overflow", "river",
        "drain", "inundated", "knee-deep", "waist-deep", "canal", "rainwater", "breach"
    ],
    "Cyclone": [
        "cyclone", "wind", "gust", "gale", "storm", "surge", "roof", "uprooted",
        "tree fell", "power line", "tin sheet", "coastal", "squall", "hurricane"
    ],
    "Heatwave": [
        "heat", "heatwave", "sunstroke", "dehydration", "hot", "temperature",
        "scorching", "fainted", "sun", "drought", "water scarcity", "heat stroke"
    ],
    "Road blockage": [
        "road", "blocked", "blockage", "bridge", "fallen tree", "cut off",
        "highway", "ambulance stuck", "debris", "mudslide", "access", "impassable"
    ],
}

HIGH_SEVERITY_SIGNALS = [
    "trapped", "stranded", "rising fast", "waist-deep", "chest-deep", "elderly",
    "infant", "medical", "oxygen", "dialysis", "collapsed", "roof blown",
    "electric", "live wire", "unconscious", "critical", "urgent", "cut off"
]
MEDIUM_SEVERITY_SIGNALS = [
    "knee-deep", "heavy wind", "power out", "drainage", "road blocked",
    "drinking water", "shelter", "assistance", "damaged", "moderate"
]


def classify_report_text(description: str, village: str = "", area: str = "") -> Dict[str, Any]:
    text = f"{description} {village} {area}".lower()
    scores: Dict[str, List[str]] = {}

    for category, keywords in CATEGORY_KEYWORDS.items():
        matched = [kw for kw in keywords if kw in text]
        if matched:
            scores[category] = matched

    if not scores:
        suggested_category = "Other emergencies"
        matched_keywords: List[str] = []
        confidence = 0.58
    else:
        suggested_category = max(scores.keys(), key=lambda c: len(scores[c]))
        matched_keywords = scores[suggested_category]
        confidence = min(0.96, 0.65 + 0.08 * len(matched_keywords))

    high_hits = [sig for sig in HIGH_SEVERITY_SIGNALS if sig in text]
    med_hits = [sig for sig in MEDIUM_SEVERITY_SIGNALS if sig in text]

    if high_hits:
        severity = "High"
        sev_reason = f"High-risk signals detected ({', '.join(high_hits[:3])})."
    elif med_hits or len(matched_keywords) >= 2:
        severity = "Medium"
        sev_reason = (
            f"Moderate impact indicators ({', '.join(med_hits[:3])})."
            if med_hits
            else "Multiple hazard keywords matched."
        )
    else:
        severity = "Low"
        sev_reason = "No acute life-safety or structural-collapse keywords detected."

    words = [w for w in description.strip().split() if len(w) > 2]
    is_incomplete = len(words) < 5
    flag_reason = (
        "Report description is very brief (<5 meaningful words); authority verification recommended."
        if is_incomplete
        else ""
    )

    if matched_keywords:
        explanation = (
            f"[Prototype Rule-Based Classifier] Matched {suggested_category} keywords: "
            f"{', '.join(matched_keywords[:4])}. {sev_reason}"
        )
    else:
        explanation = (
            f"[Prototype Rule-Based Classifier] No primary hazard keywords matched; "
            f"categorized under 'Other emergencies' for officer review. {sev_reason}"
        )

    return {
        "ai_suggested_category": suggested_category,
        "ai_severity": severity,
        "ai_explanation": explanation,
        "ai_confidence": round(confidence, 2),
        "is_flagged_incomplete": 1 if is_incomplete else 0,
        "flag_reason": flag_reason,
        "engine_label": "Prototype Rule-Based AI (No External LLM Connected)"
        if not is_external_ai_configured()
        else "Configured AI Integration",
    }


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def recompute_duplicate_groups(conn) -> None:
    """
    Groups citizen reports with the same category in the exact same village/mandal,
    or within 3.5 km ONLY when distinct non-centroid GPS coordinates are present.
    """
    rows = conn.execute(
        """
        SELECT id, village, village_code, mandal_code, district_code, lat, lng, ai_suggested_category
        FROM citizen_reports ORDER BY id ASC
        """
    ).fetchall()
    reports = [dict(r) for r in rows]
    groups: List[List[Dict[str, Any]]] = []

    for rep in reports:
        placed = False
        for grp in groups:
            rep0 = grp[0]
            same_cat = rep["ai_suggested_category"] == rep0["ai_suggested_category"]
            if not same_cat:
                continue
            vcode_a = (rep.get("village_code") or "").strip()
            vcode_b = (rep0.get("village_code") or "").strip()
            mcode_a = (rep.get("mandal_code") or "").strip()
            mcode_b = (rep0.get("mandal_code") or "").strip()
            if vcode_a and vcode_b:
                same_place = vcode_a == vcode_b
            elif mcode_a and mcode_b:
                same_place = (mcode_a == mcode_b) and (
                    rep["village"].strip().lower() == rep0["village"].strip().lower()
                )
            else:
                same_village = rep["village"].strip().lower() == rep0["village"].strip().lower()
                dist = haversine_km(rep["lat"], rep["lng"], rep0["lat"], rep0["lng"])
                same_place = same_village and dist <= 3.5
            if same_place:
                grp.append(rep)
                placed = True
                break
        if not placed:
            groups.append([rep])

    for idx, grp in enumerate(groups, start=1):
        grp_id = f"DUP-G{idx:02d}" if len(grp) > 1 else ""
        count = len(grp)
        for rep in grp:
            conn.execute(
                "UPDATE citizen_reports SET duplicate_group_id = ?, duplicate_count = ? WHERE id = ?",
                (grp_id, count, rep["id"]),
            )


def calculate_household_priority(
    household: Dict[str, Any], active_alerts: List[Dict[str, Any]]
) -> Dict[str, Any]:
    """
    Transparent rule-based priority scoring (0-100) with factor breakdown.
    """
    score = 0
    factors: List[Dict[str, Any]] = []

    status = household.get("response_status", "Not Yet Contacted")
    if status == "Assistance Required":
        score += 38
        factors.append({"factor": "Response Status: Assistance Required", "points": 38})
    elif status == "No Response":
        score += 30
        factors.append({"factor": "Response Status: No Response after alert", "points": 30})
    elif status == "Not Yet Contacted":
        score += 12
        factors.append({"factor": "Response Status: Not Yet Contacted", "points": 12})
    else:
        factors.append({"factor": "Response Status: Confirmed Safe", "points": 0})

    vulns = household.get("vulnerability_indicators", [])
    if isinstance(vulns, str):
        try:
            vulns = json.loads(vulns)
        except Exception:
            vulns = []

    vuln_points = 0
    if vulns:
        vuln_points = min(28, len(vulns) * 9)
        score += vuln_points
        factors.append(
            {
                "factor": f"Vulnerability Indicators ({', '.join(vulns)})",
                "points": vuln_points,
            }
        )

    age = int(household.get("age", 40))
    if age >= 65 and not any("elderly" in v.lower() for v in vulns):
        score += 10
        factors.append({"factor": f"Senior Resident (Age {age})", "points": 10})

    # Active disaster severity matching LGD administrative codes first
    hh_dc = (household.get("district_code") or "").strip()
    hh_mc = (household.get("mandal_code") or "").strip()
    hh_vc = (household.get("village_code") or "").strip()
    area_alerts = []
    for a in active_alerts:
        if a.get("status") != "Published":
            continue
        a_dc = (a.get("district_code") or "").strip()
        a_mc = (a.get("mandal_code") or "").strip()
        a_vc = (a.get("village_code") or "").strip()
        if not a_dc:
            area_alerts.append(a)
        elif hh_dc and a_dc == hh_dc:
            if a_vc and hh_vc and a_vc != hh_vc:
                continue
            if a_mc and hh_mc and a_mc != hh_mc:
                continue
            area_alerts.append(a)
        elif not hh_dc and (
            a.get("area", "").lower() == household.get("area", "").lower()
            or a.get("village", "").lower() == household.get("village", "").lower()
        ):
            area_alerts.append(a)
    highest_sev = "None"
    sev_pts = 0
    for a in area_alerts:
        if a.get("severity") == "High":
            highest_sev = "High"
            sev_pts = 20
            break
        elif a.get("severity") == "Medium" and sev_pts < 12:
            highest_sev = "Medium"
            sev_pts = 12
        elif a.get("severity") == "Low" and sev_pts < 5:
            highest_sev = "Low"
            sev_pts = 5

    if sev_pts > 0:
        score += sev_pts
        factors.append(
            {"factor": f"Active {highest_sev}-Severity Alert in Area", "points": sev_pts}
        )

    loc_risk = household.get("location_risk", "Moderate")
    if loc_risk in ("High", "Coastal Low-Lying", "Floodplain"):
        score += 10
        factors.append({"factor": f"High Location Risk ({loc_risk})", "points": 10})
    elif loc_risk == "Moderate":
        score += 4
        factors.append({"factor": "Moderate Location Risk", "points": 4})

    need = (household.get("assistance_need") or "").strip()
    if need:
        score += 8
        factors.append({"factor": f"Reported Need: {need}", "points": 8})

    score = min(100, score)

    if status == "Confirmed Safe":
        priority_level = "Low"
        score = min(score, 20)
    elif score >= 75:
        priority_level = "Critical"
    elif score >= 52:
        priority_level = "High"
    elif score >= 30:
        priority_level = "Medium"
    else:
        priority_level = "Low"

    reason_parts = [f"{f['factor']} (+{f['points']})" for f in factors if f["points"] > 0]
    explanation = (
        f"Score {score}/100 ({priority_level}). Key drivers: " + "; ".join(reason_parts)
        if reason_parts
        else "Household is confirmed safe with no active follow-up flags."
    )

    return {
        "household_id": household["id"],
        "household_code": household["household_code"],
        "head_name": household["head_name"],
        "age": household["age"],
        "village": household["village"],
        "area": household["area"],
        "response_status": status,
        "vulnerability_indicators": vulns,
        "assistance_need": need,
        "priority_score": score,
        "priority_level": priority_level,
        "factors": factors,
        "explanation": explanation,
    }


PHRASE_TRANSLATIONS: Dict[str, Dict[str, str]] = {
    "Telugu": {
        "Stay indoors away from windows and secure loose outdoor items.": "కిటికీలకు దూరంగా ఇంటి లోపలే ఉండండి మరియు బయట ఉన్న వస్తువులను సురక్షితంగా కట్టండి.",
        "Move to the nearest elevated cyclone shelter immediately if water enters your home.": "మీ ఇంట్లోకి నీరు ప్రవేశిస్తే వెంటనే సమీపంలోని ఎత్తైన తుఫాను ఆశ్రయ కేంద్రానికి వెళ్లండి.",
        "Keep emergency kit, drinking water, flashlight, and medicines ready.": "అత్యవసర కిట్, త్రాగునీరు, టార్చ్‌లైట్ మరియు మందులను సిద్ధంగా ఉంచుకోండి.",
        "Avoid flooded roads, fallen power lines, and coastal embankments.": "వరద నీటితో నిండిన రోడ్లు, పడిపోయిన విద్యుత్ తీగలు మరియు తీర ప్రాంతాలకు దూరంగా ఉండండి.",
        "Confirm your safety on the SURAKSHA Citizen Portal or press I NEED HELP for volunteer support.": "సురక్ష సిటిజన్ పోర్టల్‌లో మీ భద్రతను నిర్ధారించండి లేదా వాలంటీర్ సహాయం కోసం 'నాకు సహాయం కావాలి' బటన్‌ను నొక్కండి.",
        "Drink plenty of water and avoid outdoor work between 11 AM and 4 PM.": "తగినంత నీరు త్రాగండి మరియు ఉదయం 11 నుండి సాయంత్రం 4 గంటల వరకు బయట పనులను నివారించండి.",
        "Let officers know you are safe using the website or by calling 1077.": "మీరు సురక్షితంగా ఉన్నారని ఈ వెబ్‌సైట్ ద్వారా లేదా 1077 కు కాల్ చేసి అధికారులకు తెలియజేయండి.",
        "Move to the nearest elevated shelter immediately if water enters your home.": "మీ ఇంట్లోకి నీరు వస్తే వెంటనే దగ్గరలోని ఎత్తైన సురక్షిత ఆశ్రయానికి వెళ్లండి.",
        "Keep drinking water, a torch, and medicines ready.": "త్రాగునీరు, టార్చ్‌లైట్ మరియు మందులను సిద్ధంగా ఉంచుకోండి.",
        "Stay indoors away from windows and avoid flooded roads or fallen power lines.": "కిటికీలకు దూరంగా ఇంట్లోనే ఉండండి మరియు నీరు నిండిన రోడ్లు లేదా పడిపోయిన విద్యుత్ తీగలకు దూరంగా ఉండండి.",
        "Evacuate low-lying areas immediately and carry essential documents.": "లోతట్టు ప్రాంతాలను వెంటనే ఖాళీ చేసి, అవసరమైన పత్రాలను మీతో తీసుకెళ్లండి.",
    },
    "Hindi": {
        "Stay indoors away from windows and secure loose outdoor items.": "खिड़कियों से दूर घर के अंदर रहें और बाहर रखी ढीली वस्तुओं को सुरक्षित बांधें।",
        "Move to the nearest elevated cyclone shelter immediately if water enters your home.": "यदि आपके घर में पानी घुसता है, तो तुरंत निकटतम ऊंचे चक्रवात आश्रय स्थल पर जाएं।",
        "Keep emergency kit, drinking water, flashlight, and medicines ready.": "आपातकालीन किट, पीने का पानी, टॉर्च और दवाइयाँ तैयार रखें।",
        "Avoid flooded roads, fallen power lines, and coastal embankments.": "जलमग्न सड़कों, गिरे हुए बिजली के तारों और तटीय किनारों से दूर रहें।",
        "Confirm your safety on the SURAKSHA Citizen Portal or press I NEED HELP for volunteer support.": "सुरक्षा सिटिज़न पोर्टल पर अपनी सुरक्षा की पुष्टि करें या स्वयंसेवक सहायता के लिए 'मुझे मदद चाहिए' दबाएं।",
        "Drink plenty of water and avoid outdoor work between 11 AM and 4 PM.": "पर्याप्त पानी पिएं और सुबह 11 बजे से शाम 4 बजे के बीच बाहर के काम से बचें।",
        "Let officers know you are safe using the website or by calling 1077.": "वेबसाइट पर या 1077 पर कॉल करके अधिकारियों को बताएं कि आप सुरक्षित हैं।",
        "Move to the nearest elevated shelter immediately if water enters your home.": "यदि आपके घर में पानी घुसता है तो तुरंत पास के ऊंचे सुरक्षित आश्रय में जाएं।",
        "Keep drinking water, a torch, and medicines ready.": "पीने का पानी, टॉर्च और ज़रूरी दवाइयाँ तैयार रखें।",
        "Stay indoors away from windows and avoid flooded roads or fallen power lines.": "खिड़कियों से दूर घर के अंदर रहें और पानी भरी सड़कों या गिरे बिजली के तारों से बचें।",
        "Evacuate low-lying areas immediately and carry essential documents.": "निचले इलाकों को तुरंत खाली करें और आवश्यक दस्तावेज साथ रखें।",
    },
}

WORD_GLOSSARY: Dict[str, Dict[str, str]] = {
    "Telugu": {
        "cyclone": "తుఫాను",
        "flood": "వరద",
        "heatwave": "వడగాల్పు",
        "warning": "హెచ్చరిక",
        "alert": "అప్రమత్తత",
        "shelter": "ఆశ్రయ కేంద్రం",
        "evacuate": "సురక్షిత ప్రాంతానికి తరలండి",
        "water": "నీరు",
        "safe": "సురక్షితం",
        "help": "సహాయం",
        "indoors": "ఇంటి లోపల",
        "emergency": "అత్యవసర",
        "volunteer": "వాలంటీర్",
        "medicines": "మందులు",
        "power": "విద్యుత్",
        "roads": "రోడ్లు",
        "coastal": "తీర ప్రాంత",
        "village": "గ్రామం",
        "stay": "ఉండండి",
        "immediately": "వెంటనే",
    },
    "Hindi": {
        "cyclone": "चक्रवात",
        "flood": "बाढ़",
        "heatwave": "लू / हीटवेव",
        "warning": "चेतावनी",
        "alert": "अलर्ट",
        "shelter": "आश्रय स्थल",
        "evacuate": "सुरक्षित स्थान पर जाएं",
        "water": "पानी",
        "safe": "सुरक्षित",
        "help": "सहायता",
        "indoors": "घर के अंदर",
        "emergency": "आपातकालीन",
        "volunteer": "स्वयंसेवक",
        "medicines": "दवाइयाँ",
        "power": "बिजली",
        "roads": "सड़कें",
        "coastal": "तटीय",
        "village": "गाँव",
        "stay": "रहें",
        "immediately": "तुरंत",
    },
}


def translate_instructions(text: str, target_language: str) -> Dict[str, Any]:
    if target_language == "English":
        return {
            "source_text": text,
            "target_language": "English",
            "translated_text": text,
            "method": "Original English Text",
            "requires_human_review": True,
            "disclaimer": "Prototype Translation Assistant — verify wording with an authorized officer before official broadcast.",
        }

    phrases = PHRASE_TRANSLATIONS.get(target_language, {})
    glossary = WORD_GLOSSARY.get(target_language, {})

    # Sentence-level exact & partial matching + transparent glossary fallback
    sentences = [s.strip() for s in text.replace("\n", ". ").split(".") if s.strip()]
    translated_parts: List[str] = []
    matched_exact = 0

    for sent in sentences:
        sent_dot = sent if sent.endswith(".") else sent + "."
        if sent_dot in phrases:
            translated_parts.append(phrases[sent_dot])
            matched_exact += 1
            continue

        # Check keyword similarity to phrase bank
        lower_sent = sent.lower()
        best_phrase = None
        best_overlap = 0
        for eng_p, trans_p in phrases.items():
            eng_words = set(w.strip(".,") for w in eng_p.lower().split() if len(w) > 3)
            sent_words = set(w.strip(".,") for w in lower_sent.split() if len(w) > 3)
            overlap = len(eng_words & sent_words)
            if overlap > best_overlap and overlap >= 3:
                best_overlap = overlap
                best_phrase = trans_p

        if best_phrase:
            translated_parts.append(best_phrase)
            matched_exact += 1
        else:
            # Rule-based keyword substitution fallback for arbitrary officer text
            tokens = sent.split()
            replaced_tokens = []
            for tok in tokens:
                clean = tok.strip(".,!?:;").lower()
                if clean in glossary:
                    replaced_tokens.append(glossary[clean])
                else:
                    replaced_tokens.append(tok)
            prefix = "[అనువాద డ్రాఫ్ట్]" if target_language == "Telugu" else "[अनुवाद ड्राफ्ट]"
            translated_parts.append(f"{prefix} " + " ".join(replaced_tokens))

    translated_text = " ".join(translated_parts)
    if not translated_text.strip():
        translated_text = text

    return {
        "source_text": text,
        "target_language": target_language,
        "translated_text": translated_text,
        "method": f"Prototype Phrase & Glossary Translator ({matched_exact}/{max(1, len(sentences))} standard emergency clauses matched)",
        "requires_human_review": True,
        "disclaimer": "Prototype AI Translation — REQUIRES HUMAN OFFICER REVIEW before public distribution.",
    }


def generate_ai_insights(
    households: List[Dict[str, Any]],
    reports: List[Dict[str, Any]],
    alerts: List[Dict[str, Any]],
    volunteers: List[Dict[str, Any]],
    tasks: List[Dict[str, Any]],
    priorities: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    insights: List[Dict[str, Any]] = []

    # 1. Areas receiving multiple reports of same type
    area_cat_counts: Dict[Tuple[str, str], int] = {}
    for r in reports:
        key = (r["village"], r["ai_suggested_category"])
        area_cat_counts[key] = area_cat_counts.get(key, 0) + 1

    for (village, cat), cnt in sorted(area_cat_counts.items(), key=lambda x: -x[1]):
        if cnt >= 2:
            insights.append(
                {
                    "id": f"cluster-{village}-{cat}",
                    "type": "Report Cluster",
                    "severity": "High" if cnt >= 3 else "Medium",
                    "title": f"{cnt} {cat} reports clustered in {village}",
                    "detail": f"Multiple citizen/volunteer reports point to {cat.lower()} impact in {village}. Recommend officer verification and checking duplicate group details.",
                    "action_route": "/admin/people?tab=incoming",
                    "action_label": "Inspect Reports",
                }
            )

    # 2. High-priority / non-responsive vulnerable households
    follow_ups = [
        p
        for p in priorities
        if p["response_status"] in ("No Response", "Assistance Required")
        and p["priority_level"] in ("Critical", "High")
    ]
    if follow_ups:
        top = follow_ups[0]
        insights.append(
            {
                "id": "followup-households",
                "type": "Household Follow-Up",
                "severity": "High",
                "title": f"{len(follow_ups)} high-priority households require urgent follow-up",
                "detail": f"Top priority: {top['head_name']} ({top['household_code']}, {top['village']}) — {top['response_status']}, Priority Score {top['priority_score']}/100.",
                "action_route": "/admin/rescue",
                "action_label": "Assign Volunteer",
            }
        )

    # 3. Low response rate areas
    village_stats: Dict[str, Dict[str, int]] = {}
    for h in households:
        v = h["village"]
        if v not in village_stats:
            village_stats[v] = {"total": 0, "confirmed": 0, "no_resp": 0}
        village_stats[v]["total"] += 1
        if h["response_status"] == "Confirmed Safe":
            village_stats[v]["confirmed"] += 1
        if h["response_status"] in ("No Response", "Not Yet Contacted"):
            village_stats[v]["no_resp"] += 1

    for v, st in village_stats.items():
        if st["total"] >= 2:
            rate = round((st["confirmed"] / st["total"]) * 100)
            if rate < 50 and st["no_resp"] >= 2:
                insights.append(
                    {
                        "id": f"low-resp-{v}",
                        "type": "Low Response Rate",
                        "severity": "Medium",
                        "title": f"Low confirmation rate in {v} ({rate}% confirmed safe)",
                        "detail": f"{st['no_resp']} of {st['total']} registered households in {v} have not confirmed safety. Consider voice/SMS re-dispatch or volunteer door-to-door check.",
                        "action_route": "/admin/people?tab=households",
                        "action_label": "View Households",
                    }
                )

    # 4. Volunteer coordination recommendations
    avail_vols = [
        v for v in volunteers if v["availability"] == "Available" and v["verification_status"] == "Verified"
    ]
    unassigned_tasks = [t for t in tasks if not t.get("assigned_volunteer_id") and t["status"] == "Pending"]
    if unassigned_tasks and avail_vols:
        insights.append(
            {
                "id": "vol-match",
                "type": "Volunteer Coordination",
                "severity": "Medium",
                "title": f"{len(unassigned_tasks)} pending task(s) can be matched with {len(avail_vols)} available volunteers",
                "detail": f"Verified responders including {avail_vols[0]['name']} ({avail_vols[0]['village']}) are currently available for dispatch.",
                "action_route": "/admin/rescue",
                "action_label": "Coordinate Tasks",
            }
        )
    elif avail_vols and follow_ups:
        insights.append(
            {
                "id": "vol-deploy",
                "type": "Volunteer Coordination",
                "severity": "Low",
                "title": f"{len(avail_vols)} verified volunteers ready near affected zones",
                "detail": f"Nearest available responder: {avail_vols[0]['name']} stationed in {avail_vols[0]['village']} ({avail_vols[0]['assigned_area']}).",
                "action_route": "/admin/rescue",
                "action_label": "Dispatch Team",
            }
        )

    if not insights:
        insights.append(
            {
                "id": "all-clear",
                "type": "System Status",
                "severity": "Low",
                "title": "All monitored zones are currently stable",
                "detail": "No unaddressed high-severity report clusters or unassigned critical tasks detected.",
                "action_route": "/admin",
                "action_label": "Open Dashboard",
            }
        )

    return insights
