"""
Extract official Government of India Local Government Directory (LGD) data
from lgd_villages.parquet into lightweight JSON files for SURAKSHA.

Source: https://lgdirectory.gov.in/downloadDirectory.do
Attribution: Local Government Directory (LGD), Government of India
"""

import hashlib
import json
import sys
from pathlib import Path

SCRATCH_TOOLS = Path(
    r"C:\Users\DELL\.gemini\antigravity\brain\e1c25ae1-3432-4ff0-b044-33eada954b94\scratch\_pytools"
)
if SCRATCH_TOOLS.exists():
    sys.path.insert(0, str(SCRATCH_TOOLS))

import pyarrow.parquet as pq  # type: ignore

DEFAULT_PARQUET = Path(
    r"C:\Users\DELL\.gemini\antigravity\brain\e1c25ae1-3432-4ff0-b044-33eada954b94\scratch\lgd_villages.parquet"
)
OUT_DIR = Path(__file__).resolve().parent.parent / "app" / "data"


def clean_str(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s.lower() in ("none", "nan", "null") else s


def extract_lgd(parquet_path: Path, out_dir: Path, village_state_codes=("36",)) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    sha256 = hashlib.sha256(parquet_path.read_bytes()).hexdigest()

    cols = [
        "state_code",
        "state_name",
        "district_code",
        "district_name",
        "subdistrict_code",
        "subdistrict_name",
        "village_code",
        "village_name",
        "local_language_name",
        "village_category",
        "village_status",
        "census_2011_code",
    ]
    table = pq.read_table(parquet_path, columns=cols)
    data = table.to_pydict()
    total_rows = table.num_rows

    states = {}
    districts = {}
    subdistricts = {}
    telangana_villages = []

    st_codes = data["state_code"]
    st_names = data["state_name"]
    d_codes = data["district_code"]
    d_names = data["district_name"]
    sd_codes = data["subdistrict_code"]
    sd_names = data["subdistrict_name"]
    v_codes = data["village_code"]
    v_names = data["village_name"]
    v_local = data["local_language_name"]
    v_cat = data["village_category"]
    v_status = data["village_status"]
    c2011 = data["census_2011_code"]

    for i in range(total_rows):
        sc = clean_str(st_codes[i])
        sn = clean_str(st_names[i])
        dc = clean_str(d_codes[i])
        dn = clean_str(d_names[i])
        sdc = clean_str(sd_codes[i])
        sdn = clean_str(sd_names[i])

        if sc and sc not in states:
            states[sc] = {"code": sc, "name": sn}
        if dc and dc not in districts:
            districts[dc] = {"code": dc, "state_code": sc, "name": dn}
        if sdc and sdc not in subdistricts:
            subdistricts[sdc] = {"code": sdc, "district_code": dc, "state_code": sc, "name": sdn}

        if sc in village_state_codes:
            vc = clean_str(v_codes[i])
            vn = clean_str(v_names[i])
            if vc and vn:
                telangana_villages.append(
                    {
                        "code": vc,
                        "subdistrict_code": sdc,
                        "district_code": dc,
                        "name": vn,
                        "local_name": clean_str(v_local[i]),
                        "category": clean_str(v_cat[i]),
                        "status": clean_str(v_status[i]),
                        "census_2011_code": clean_str(c2011[i]),
                    }
                )

    states_list = sorted(states.values(), key=lambda x: x["name"].lower())
    districts_list = sorted(districts.values(), key=lambda x: (x["state_code"], x["name"].lower()))
    subdistricts_list = sorted(
        subdistricts.values(), key=lambda x: (x["district_code"], x["name"].lower())
    )
    telangana_villages.sort(key=lambda x: (x["subdistrict_code"], x["name"].lower()))

    admin_payload = {
        "states": states_list,
        "districts": districts_list,
        "subdistricts": subdistricts_list,
    }
    (out_dir / "india_lgd_admin.json").write_text(
        json.dumps(admin_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    (out_dir / "telangana_lgd_villages.json").write_text(
        json.dumps(telangana_villages, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    meta = {
        "source_name": "Local Government Directory (LGD), Government of India",
        "source_url": "https://lgdirectory.gov.in/downloadDirectory.do",
        "upstream_archive": "https://github.com/vanga/india-local-government-directory",
        "source_export_date": "2026-05-25",
        "parquet_sha256": sha256,
        "license_note": "Official public LGD download directory data. Attribute Local Government Directory, Government of India.",
        "counts": {
            "total_india_villages_in_source": total_rows,
            "states": len(states_list),
            "districts": len(districts_list),
            "subdistricts": len(subdistricts_list),
            "bundled_village_states": list(village_state_codes),
            "telangana_villages": len(telangana_villages),
        },
    }
    (out_dir / "lgd_meta.json").write_text(
        json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(
        f"Exported: {len(states_list)} states, {len(districts_list)} districts, "
        f"{len(subdistricts_list)} mandals/subdistricts, {len(telangana_villages)} Telangana villages."
    )


if __name__ == "__main__":
    p = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PARQUET
    extract_lgd(p, OUT_DIR)
