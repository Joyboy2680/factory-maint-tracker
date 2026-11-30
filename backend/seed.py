import json
from pathlib import Path
from sqlalchemy.orm import Session
from backend.database import SessionLocal, init_db
from backend.models import Zone, Machine, SparePart, Fixture, DailyCheck

DATA_DIR = Path(__file__).parent / "data"

def seed_database():
    init_db()
    db: Session = SessionLocal()
    try:
        # 1. Seed Zones
        if db.query(Zone).count() == 0:
            zones_file = DATA_DIR / "zones.json"
            if zones_file.exists():
                with open(zones_file, "r", encoding="utf-8") as f:
                    z_list = json.load(f)
                for z in z_list:
                    zone = Zone(
                        code=z.get("code"),
                        name=z.get("name", z.get("code")),
                        name_th=z.get("nameTh", z.get("name")),
                        color=z.get("color", "#3b82f6"),
                        icon=z.get("icon", "⚙️"),
                        flag=z.get("flag", "🤖"),
                        groups_json=json.dumps(z.get("groups", []))
                    )
                    db.merge(zone)
                db.commit()
                print(f"[Seed] Ingested {len(z_list)} zones")

        # 2. Seed Machines
        if db.query(Machine).count() == 0:
            mc_file = DATA_DIR / "machines.json"
            if mc_file.exists():
                with open(mc_file, "r", encoding="utf-8") as f:
                    mc_list = json.load(f)
                for idx, m in enumerate(mc_list):
                    # Initial realistic statuses
                    st = "IDLE" if idx % 13 == 0 else ("PM_DUE" if idx % 23 == 0 else "RUNNING")
                    mc = Machine(
                        code=m.get("code"),
                        name=m.get("name", m.get("code")),
                        zone=m.get("zone", "AUTOMATION"),
                        group=m.get("group", ""),
                        status=st,
                        notes=""
                    )
                    db.merge(mc)
                db.commit()
                print(f"[Seed] Ingested {len(mc_list)} machines")

        # 3. Seed Spares
        if db.query(SparePart).count() == 0:
            sp_file = DATA_DIR / "spares.json"
            if sp_file.exists():
                with open(sp_file, "r", encoding="utf-8") as f:
                    sp_list = json.load(f)
                for s in sp_list:
                    sp = SparePart(
                        id=s.get("id"),
                        name=s.get("name", s.get("item", f"Part {s.get('id')}")),
                        code=s.get("code", s.get("part_no")),
                        zone=s.get("zone", "AUTOMATION"),
                        group=s.get("group", ""),
                        qty=s.get("qty", 0),
                        min_qty=s.get("min", 1),
                        unit=s.get("unit", "ชิ้น"),
                        location=s.get("location", ""),
                        img=s.get("img")
                    )
                    db.merge(sp)
                db.commit()
                print(f"[Seed] Ingested {len(sp_list)} spare parts")

        # 4. Seed Fixtures
        if db.query(Fixture).count() == 0:
            sample_fixtures = [
                ("FX-ALL-001", "ICT Standard Fixture 01", "FIXTURE", "Monthly PM (30 Days)"),
                ("FX-ALL-002", "ICT Dual-Stage Fixture 02", "FIXTURE", "Monthly PM (30 Days)"),
                ("FX-ALL-003", "FCT High-Voltage Bed 03", "FIXTURE", "Bi-Weekly PM (15 Days)"),
                ("FX-KOI-101", "Koito Headlamp Alignment Fixture", "KOITO", "Monthly PM (30 Days)"),
                ("FX-KOI-102", "Koito Auto-Screw Fixture B", "KOITO", "Monthly PM (30 Days)"),
                ("FX-BOS-201", "Bosch Sensor Testing Fixture A", "BOSCH", "Weekly PM (7 Days)"),
                ("FX-BOS-202", "Bosch Actuator Bed 02", "BOSCH", "Monthly PM (30 Days)"),
            ]
            for c, n, z, cy in sample_fixtures:
                db.merge(Fixture(code=c, name=n, zone=z, cycle_desc=cy, status="ACTIVE"))
            db.commit()
            print("[Seed] Ingested initial fixtures")

    finally:
        db.close()

if __name__ == "__main__":
    seed_database()
