from datetime import datetime
from typing import Optional, Dict, Any, List
from pydantic import BaseModel

class HealthResponse(BaseModel):
    status: str = "ok"
    version: str = "2.0.0-modern"
    database: str = "connected"
    total_machines: int = 0
    total_zones: int = 0
    total_spares: int = 0

class ZoneSchema(BaseModel):
    code: str
    name: str
    name_th: Optional[str] = None
    color: str = "#3b82f6"
    icon: str = "⚙️"
    flag: str = "🤖"

    class Config:
        from_attributes = True

class MachineSchema(BaseModel):
    code: str
    name: str
    zone: str
    group: Optional[str] = None
    status: str = "RUNNING"
    last_inspected_at: Optional[datetime] = None
    notes: Optional[str] = None

    class Config:
        from_attributes = True

class MachineStatusUpdate(BaseModel):
    status: str
    notes: Optional[str] = None

class SparePartSchema(BaseModel):
    id: int
    name: str
    code: Optional[str] = None
    zone: str = "ALL"
    group: Optional[str] = None
    qty: int = 0
    min_qty: int = 1
    unit: Optional[str] = "ชิ้น"
    location: Optional[str] = None
    img: Optional[str] = None

    class Config:
        from_attributes = True

class SpareIssueRequest(BaseModel):
    qty: int = 1

class DailyCheckCreate(BaseModel):
    machine_code: str
    date: str
    shift: str = "DAY"
    inspector: str = "Technician"
    scores: Dict[str, str] = {}
    status: str = "PASS"

class DailyCheckSchema(BaseModel):
    id: int
    machine_code: str
    zone: str
    date: str
    shift: str
    inspector: str
    score_items_json: str
    status: str
    created_at: datetime

    class Config:
        from_attributes = True

class FixtureSchema(BaseModel):
    code: str
    name: str
    zone: str
    cycle_desc: str
    status: str

    class Config:
        from_attributes = True

class KpiResponse(BaseModel):
    total_machines: int
    running_machines: int
    idle_machines: int
    pm_due_machines: int
    total_spares: int
    low_stock_spares: int
    total_fixtures: int
    checks_today: int
