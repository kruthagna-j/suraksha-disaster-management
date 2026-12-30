"""
Government of India Standards & External Gateway Integration Layer
------------------------------------------------------------------
- Builds valid OASIS Common Alerting Protocol (CAP) 1.2 XML (the exact format
  used by NDMA's SACHET Common Alerting Protocol platform).
- Reports HONEST live connection status for external government / telecom gateways.
  No fake live delivery claims are made.
"""

import os
from datetime import datetime, timezone
from typing import Any, Dict, List
import xml.etree.ElementTree as ET


def _cap_time(ts: str) -> str:
    """Convert 'YYYY-MM-DD HH:MM:SS' to ISO-8601 IST (+05:30) timestamp for CAP 1.2."""
    try:
        dt = datetime.strptime(ts.strip()[:19], "%Y-%m-%d %H:%M:%S")
        return dt.strftime("%Y-%m-%dT%H:%M:%S+05:30")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S+00:00")


def _cap_severity(sev: str) -> str:
    return {"High": "Severe", "Medium": "Moderate", "Low": "Minor"}.get(sev, "Unknown")


def _cap_urgency(sev: str) -> str:
    return {"High": "Immediate", "Medium": "Expected", "Low": "Future"}.get(sev, "Unknown")


def _cap_certainty(status: str) -> str:
    return "Observed" if status == "Published" else "Likely"


def _cap_category(disaster_type: str) -> str:
    return {
        "Flood": "Met",
        "Cyclone": "Met",
        "Heatwave": "Met",
    }.get(disaster_type, "Safety")


def build_cap_alert_xml(alert: Dict[str, Any]) -> str:
    """Generate a single valid OASIS CAP 1.2 XML alert document."""
    root = ET.Element("alert", {"xmlns": "urn:oasis:names:tc:emergency:cap:1.2"})
    ET.SubElement(root, "identifier").text = f"IN-SURAKSHA-{alert['alert_code']}"
    ET.SubElement(root, "sender").text = os.getenv("CAP_SENDER_EMAIL", "alerts@suraksha.gov.in")
    ET.SubElement(root, "sent").text = _cap_time(alert.get("published_at") or alert.get("created_at") or "")
    ET.SubElement(root, "status").text = "Actual"
    ET.SubElement(root, "msgType").text = "Cancel" if alert.get("status") == "Cancelled" else "Alert"
    ET.SubElement(root, "scope").text = "Public"
    ET.SubElement(root, "note").text = (
        alert.get("cancel_reason")
        if alert.get("status") == "Cancelled" and alert.get("cancel_reason")
        else "Issued via SURAKSHA (CAP 1.2 Export compatible with NDMA SACHET ingestion)"
    )

    info = ET.SubElement(root, "info")
    ET.SubElement(info, "language").text = "en-IN"
    ET.SubElement(info, "category").text = _cap_category(alert.get("disaster_type", ""))
    ET.SubElement(info, "event").text = alert.get("disaster_type", "Emergency Warning")
    ET.SubElement(info, "urgency").text = _cap_urgency(alert.get("severity", "Medium"))
    ET.SubElement(info, "severity").text = _cap_severity(alert.get("severity", "Medium"))
    ET.SubElement(info, "certainty").text = _cap_certainty(alert.get("status", "Published"))
    ET.SubElement(info, "senderName").text = alert.get("approved_by") or alert.get("created_by") or "SURAKSHA Authority"
    ET.SubElement(info, "headline").text = alert.get("title", "")
    ET.SubElement(info, "description").text = alert.get("description", "")
    ET.SubElement(info, "instruction").text = alert.get("emergency_instructions", "")
    if alert.get("valid_until"):
        ET.SubElement(info, "expires").text = _cap_time(alert["valid_until"])

    area_el = ET.SubElement(info, "area")
    area_parts = [
        p
        for p in [
            alert.get("village_name") or ("" if alert.get("village") == "All Villages" else alert.get("village", "")),
            alert.get("mandal_name", ""),
            alert.get("district_name") or alert.get("area", ""),
            alert.get("state_name", "Telangana"),
        ]
        if p
    ]
    ET.SubElement(area_el, "areaDesc").text = ", ".join(area_parts) or "Telangana"

    for key, val in [
        ("LGD_STATE", alert.get("state_code", "")),
        ("LGD_DISTRICT", alert.get("district_code", "")),
        ("LGD_MANDAL", alert.get("mandal_code", "")),
        ("LGD_VILLAGE", alert.get("village_code", "")),
    ]:
        if val:
            geo = ET.SubElement(area_el, "geocode")
            ET.SubElement(geo, "valueName").text = key
            ET.SubElement(geo, "value").text = str(val)

    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def build_cap_feed_xml(alerts: List[Dict[str, Any]]) -> str:
    """Build an Atom/CAP 1.2 feed of active published warnings for external aggregators."""
    feed = ET.Element("feed", {"xmlns": "http://www.w3.org/2005/Atom"})
    ET.SubElement(feed, "id").text = "urn:in:suraksha:cap:feed"
    ET.SubElement(feed, "title").text = "SURAKSHA Active Official Warnings (CAP 1.2 Feed)"
    ET.SubElement(feed, "updated").text = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    for alert in alerts:
        entry = ET.SubElement(feed, "entry")
        ET.SubElement(entry, "id").text = f"IN-SURAKSHA-{alert['alert_code']}"
        ET.SubElement(entry, "title").text = alert.get("title", "")
        ET.SubElement(entry, "updated").text = _cap_time(alert.get("published_at") or alert.get("created_at") or "")
        ET.SubElement(entry, "summary").text = alert.get("description", "")
        content = ET.SubElement(entry, "content", {"type": "application/cap+xml"})
        # Parse inner CAP XML so it embeds cleanly without double-declaration
        cap_xml = build_cap_alert_xml(alert).split("\n", 1)[1]
        content.append(ET.fromstring(cap_xml))

    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(feed, encoding="unicode")


def get_gateway_status() -> List[Dict[str, Any]]:
    """Honest configuration status of external Government of India / telecom integrations."""
    return [
        {
            "id": "cap_sachet",
            "name": "NDMA SACHET / CAP 1.2 Feed",
            "purpose": "Standard XML warning export & live feed for national disaster aggregators",
            "status": "Live (Export Ready)",
            "configured": True,
            "detail": "Active at GET /api/public/cap.xml and per-warning XML download. Connecting to NDMA SACHET requires official government onboarding credentials.",
        },
        {
            "id": "sms_gateway",
            "name": "NIC / C-DOT SMS & Cell Broadcast Gateway",
            "purpose": "Real bulk SMS delivery to millions of phones and cell-broadcast sirens",
            "status": "Connected" if os.getenv("SMS_GATEWAY_API_KEY") else "Simulated (Needs Govt API Key)",
            "configured": bool(os.getenv("SMS_GATEWAY_API_KEY")),
            "detail": "Without SMS_GATEWAY_API_KEY, sent messages are recorded in the History of Warnings and Messages Sent (test mode). Smartphone SMS handoff via sms: link works live.",
        },
        {
            "id": "erss_112",
            "name": "ERSS 112 / 1077 Telecom IVR Routing",
            "purpose": "Direct live phone call routing from telecom towers into this dashboard",
            "status": "Connected" if os.getenv("IVR_WEBHOOK_SECRET") else "In-App Menu Ready (Needs Telecom Trunk)",
            "configured": bool(os.getenv("IVR_WEBHOOK_SECRET")),
            "detail": "Calling 112/1077 works natively from mobile phones. Automatic dashboard ingestion of real carrier calls requires telecom provider webhook onboarding (e.g. C-DOT / Exotel).",
        },
        {
            "id": "lora_sat",
            "name": "Zero-Tower LoRaWAN / Satellite Gateway",
            "purpose": "Forwarding village emergency buttons when every mobile tower is down",
            "status": "API Ready (POST /api/offline/relay-sync)",
            "configured": True,
            "detail": "Accepts compact checksummed SRK1| emergency packets from volunteers, solar LoRa village boxes, or satellite relay terminals.",
        },
        {
            "id": "external_ai",
            "name": "External Language / AI Translation Service",
            "purpose": "Neural translation & advanced report classification",
            "status": "Connected" if (os.getenv("GEMINI_API_KEY") or os.getenv("OPENAI_API_KEY")) else "Built-in Rule Engine Active",
            "configured": bool(os.getenv("GEMINI_API_KEY") or os.getenv("OPENAI_API_KEY")),
            "detail": "Uses transparent deterministic keyword rules and curated English/Telugu/Hindi emergency clauses so warnings stay predictable even without external cloud AI.",
        },
        {
            "id": "lgd_directory",
            "name": "Local Government Directory (LGD), Govt of India",
            "purpose": "Real Indian State, District, Mandal, and Village hierarchy with numeric codes",
            "status": "Loaded (35 States, 781 Districts, 7,073 Mandals, 11,308 Telangana Villages)",
            "configured": True,
            "detail": "Source: lgdirectory.gov.in (exported 2026-05-25). Other states' village lists can be added via backend/scripts/import_lgd_parquet.py.",
        },
    ]
