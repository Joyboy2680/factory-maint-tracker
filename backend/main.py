from contextlib import asynccontextmanager
from pathlib import Path
import json
from typing import Optional, List
from datetime import datetime

from fastapi import FastAPI, Depends, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import func

from backend.config import settings
from backend.database import get_db, init_db
from backend.models import Zone, Machine, SparePart, DailyCheck, Fixture
from backend.schemas import (
    HealthResponse,
    ZoneSchema,
    MachineSchema,
    MachineStatusUpdate,
    SparePartSchema,
    SpareIssueRequest,
    DailyCheckCreate,
    DailyCheckSchema,
    FixtureSchema,
    KpiResponse,
)
from backend.seed import seed_database

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: ensure tables and seed data
    init_db()
    seed_database()
    yield

app = FastAPI(
    title=settings.app_name,
    version="2.0.0",
    lifespan=lifespan
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ----------------- APIs -----------------

@app.get("/api/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)):
    m_count = db.query(Machine).count()
    z_count = db.query(Zone).count()
    s_count = db.query(SparePart).count()
    return HealthResponse(
        status="ok",
        version="2.0.0-modern",
        database="connected",
        total_machines=m_count,
        total_zones=z_count,
        total_spares=s_count
    )

@app.get("/api/kpi", response_model=KpiResponse)
def get_kpi(db: Session = Depends(get_db)):
    total_mc = db.query(Machine).count()
    running_mc = db.query(Machine).filter(Machine.status == "RUNNING").count()
    idle_mc = db.query(Machine).filter(Machine.status == "IDLE").count()
    pm_mc = db.query(Machine).filter(Machine.status == "PM_DUE").count()
    total_sp = db.query(SparePart).count()
    low_sp = db.query(SparePart).filter(SparePart.qty <= SparePart.min_qty).count()
    total_fx = db.query(Fixture).count()
    
    today_str = datetime.utcnow().strftime("%Y-%m-%d")
    checks_today = db.query(DailyCheck).filter(DailyCheck.date == today_str).count()

    return KpiResponse(
        total_machines=total_mc,
        running_machines=running_mc,
        idle_machines=idle_mc,
        pm_due_machines=pm_mc,
        total_spares=total_sp,
        low_stock_spares=low_sp,
        total_fixtures=total_fx,
        checks_today=checks_today
    )

@app.get("/api/zones", response_model=List[ZoneSchema])
def get_zones(db: Session = Depends(get_db)):
    return db.query(Zone).all()

@app.get("/api/machines", response_model=List[MachineSchema])
def get_machines(
    zone: Optional[str] = None,
    search: Optional[str] = None,
    status_filter: Optional[str] = None,
    db: Session = Depends(get_db)
):
    query = db.query(Machine)
    if zone and zone != "ALL":
        query = query.filter(Machine.zone == zone)
    if status_filter and status_filter != "ALL":
        query = query.filter(Machine.status == status_filter)
    if search:
        s = f"%{search.lower()}%"
        query = query.filter(
            func.lower(Machine.code).like(s) | func.lower(Machine.name).like(s)
        )
    return query.all()

@app.get("/api/machines/{code}", response_model=MachineSchema)
def get_machine(code: str, db: Session = Depends(get_db)):
    mc = db.query(Machine).filter(Machine.code == code).first()
    if not mc:
        raise HTTPException(status_code=404, detail="Machine not found")
    return mc

@app.patch("/api/machines/{code}/status", response_model=MachineSchema)
def update_machine_status(code: str, req: MachineStatusUpdate, db: Session = Depends(get_db)):
    mc = db.query(Machine).filter(Machine.code == code).first()
    if not mc:
        raise HTTPException(status_code=404, detail="Machine not found")
    mc.status = req.status
    if req.notes is not None:
        mc.notes = req.notes
    db.commit()
    db.refresh(mc)
    return mc

@app.get("/api/spares", response_model=List[SparePartSchema])
def get_spares(
    zone: Optional[str] = None,
    search: Optional[str] = None,
    low_stock: bool = False,
    db: Session = Depends(get_db)
):
    query = db.query(SparePart)
    if zone and zone != "ALL":
        query = query.filter(SparePart.zone == zone)
    if low_stock:
        query = query.filter(SparePart.qty <= SparePart.min_qty)
    if search:
        s = f"%{search.lower()}%"
        query = query.filter(
            func.lower(SparePart.name).like(s) | func.lower(SparePart.code).like(s)
        )
    return query.all()

@app.post("/api/spares/{spare_id}/issue", response_model=SparePartSchema)
def issue_spare(spare_id: int, req: SpareIssueRequest, db: Session = Depends(get_db)):
    part = db.query(SparePart).filter(SparePart.id == spare_id).first()
    if not part:
        raise HTTPException(status_code=404, detail="Part not found")
    if part.qty < req.qty:
        raise HTTPException(status_code=400, detail="Insufficient stock")
    part.qty -= req.qty
    db.commit()
    db.refresh(part)
    return part

@app.post("/api/spares/{spare_id}/replenish", response_model=SparePartSchema)
def replenish_spare(spare_id: int, req: SpareIssueRequest, db: Session = Depends(get_db)):
    part = db.query(SparePart).filter(SparePart.id == spare_id).first()
    if not part:
        raise HTTPException(status_code=404, detail="Part not found")
    part.qty += req.qty
    db.commit()
    db.refresh(part)
    return part

@app.get("/api/fixtures", response_model=List[FixtureSchema])
def get_fixtures(zone: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Fixture)
    if zone and zone != "ALL":
        query = query.filter(Fixture.zone == zone)
    return query.all()

@app.post("/api/checks", response_model=DailyCheckSchema, status_code=status.HTTP_201_CREATED)
def create_daily_check(req: DailyCheckCreate, db: Session = Depends(get_db)):
    mc = db.query(Machine).filter(Machine.code == req.machine_code).first()
    if not mc:
        raise HTTPException(status_code=404, detail="Machine not found")
    
    check = DailyCheck(
        machine_code=req.machine_code,
        zone=mc.zone,
        date=req.date,
        shift=req.shift,
        inspector=req.inspector,
        score_items_json=json.dumps(req.scores),
        status=req.status,
        created_at=datetime.utcnow()
    )
    mc.last_inspected_at = datetime.utcnow()
    db.add(check)
    db.commit()
    db.refresh(check)
    return check

@app.get("/api/checks", response_model=List[DailyCheckSchema])
def get_daily_checks(
    machine_code: Optional[str] = None,
    limit: int = 50,
    db: Session = Depends(get_db)
):
    query = db.query(DailyCheck).order_by(DailyCheck.id.desc())
    if machine_code:
        query = query.filter(DailyCheck.machine_code == machine_code)
    return query.limit(limit).all()

# ----------------- Frontend Static Files Mounting -----------------
dist_dir = Path(__file__).resolve().parent.parent / "frontend" / "dist"
assets_dir = dist_dir / "assets"
if assets_dir.exists():
    app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API route not found")
    file_path = dist_dir / full_path
    if file_path.exists() and file_path.is_file():
        return FileResponse(file_path)
    index_file = dist_dir / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return {"status": "ok", "message": "Smart Factory Maintenance API running", "api_docs": "/docs"}
