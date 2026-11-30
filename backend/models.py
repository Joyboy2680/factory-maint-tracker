from datetime import datetime
from sqlalchemy import Column, String, Integer, DateTime, Boolean, Text
from backend.database import Base

class Zone(Base):
    __tablename__ = "zones"
    code = Column(String(50), primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    name_th = Column(String(100), nullable=True)
    color = Column(String(20), default="#3b82f6")
    icon = Column(String(10), default="⚙️")
    flag = Column(String(10), default="🤖")
    groups_json = Column(Text, default="[]")

class Machine(Base):
    __tablename__ = "machines"
    code = Column(String(50), primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    zone = Column(String(50), index=True, nullable=False)
    group = Column(String(100), nullable=True)
    status = Column(String(20), default="RUNNING")  # RUNNING, IDLE, PM_DUE, LINE_STOP
    last_inspected_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)

class SparePart(Base):
    __tablename__ = "spare_parts"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    code = Column(String(100), nullable=True)
    zone = Column(String(50), index=True, default="ALL")
    group = Column(String(100), nullable=True)
    qty = Column(Integer, default=0)
    min_qty = Column(Integer, default=1)
    unit = Column(String(30), default="ชิ้น")
    location = Column(String(100), nullable=True)
    img = Column(String(150), nullable=True)

class DailyCheck(Base):
    __tablename__ = "daily_checks"
    id = Column(Integer, primary_key=True, autoincrement=True, index=True)
    machine_code = Column(String(50), index=True, nullable=False)
    zone = Column(String(50), index=True, nullable=False)
    date = Column(String(20), nullable=False)  # YYYY-MM-DD
    shift = Column(String(20), default="DAY")   # DAY, NIGHT
    inspector = Column(String(100), default="Technician")
    score_items_json = Column(Text, default="{}")  # {"1": "O", "2": "O", ...}
    status = Column(String(20), default="PASS")     # PASS, FAIL
    created_at = Column(DateTime, default=datetime.utcnow)

class Fixture(Base):
    __tablename__ = "fixtures"
    code = Column(String(50), primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    zone = Column(String(50), index=True, default="FIXTURE")
    cycle_desc = Column(String(100), default="Monthly PM")
    status = Column(String(20), default="ACTIVE")
