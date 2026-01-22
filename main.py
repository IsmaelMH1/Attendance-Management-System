import os
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from sqlalchemy import create_engine, Column, Integer, String, ForeignKey, Boolean
from sqlalchemy.orm import declarative_base, sessionmaker, relationship

from zk import ZK  # pyzk


# ----------------------------
# Device config
# ----------------------------
DEVICE_IP = os.getenv("TX628_IP", "192.168.1.201")
DEVICE_PORT = int(os.getenv("TX628_PORT", "4370"))

# ----------------------------
# Database config (SQLite)
# ----------------------------
DB_PATH = os.getenv("DB_PATH", "attendance.db")
engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()


# ----------------------------
# DB Models
# ----------------------------
class AttendanceLog(Base):
    __tablename__ = "attendance_logs"
    id = Column(Integer, primary_key=True)
    user_id = Column(String, index=True)   # PIN in device
    timestamp = Column(String, index=True) # "YYYY-MM-DD HH:MM:SS"
    status = Column(Integer, nullable=True)
    punch = Column(Integer, nullable=True)


class Schedule(Base):
    __tablename__ = "schedules"
    id = Column(Integer, primary_key=True)
    name = Column(String)

    start_time = Column(String)  # "16:00"
    end_time = Column(String)    # "00:00" supports overnight
    late_grace_min = Column(Integer, default=0)
    early_grace_min = Column(Integer, default=0)

    mon = Column(Boolean, default=True)
    tue = Column(Boolean, default=True)
    wed = Column(Boolean, default=True)
    thu = Column(Boolean, default=True)
    fri = Column(Boolean, default=True)
    sat = Column(Boolean, default=True)
    sun = Column(Boolean, default=False)

    employees = relationship("Employee", back_populates="schedule")


class Employee(Base):
    __tablename__ = "employees"
    id = Column(Integer, primary_key=True)
    user_id = Column(String, unique=True, index=True)  # device PIN
    name = Column(String)

    schedule_id = Column(Integer, ForeignKey("schedules.id"), nullable=True)
    schedule = relationship("Schedule", back_populates="employees")


Base.metadata.create_all(engine)


# ----------------------------
# Pydantic (API) Models
# ----------------------------
class AttendanceRow(BaseModel):
    user_id: str
    timestamp: str
    status: Optional[int] = None
    punch: Optional[int] = None


class EmployeeCreate(BaseModel):
    user_id: str
    name: str


class EmployeeOut(BaseModel):
    id: int
    user_id: str
    name: str
    schedule_id: Optional[int] = None

    class Config:
        from_attributes = True


class ScheduleCreate(BaseModel):
    name: str
    start_time: str
    end_time: str
    late_grace_min: int = 0
    early_grace_min: int = 0
    mon: bool = True
    tue: bool = True
    wed: bool = True
    thu: bool = True
    fri: bool = True
    sat: bool = True
    sun: bool = False


class ScheduleOut(BaseModel):
    id: int
    name: str
    start_time: str
    end_time: str
    late_grace_min: int
    early_grace_min: int
    mon: bool
    tue: bool
    wed: bool
    thu: bool
    fri: bool
    sat: bool
    sun: bool

    class Config:
        from_attributes = True


class AssignSchedule(BaseModel):
    schedule_id: Optional[int]


class DailyReportRow(BaseModel):
    employee_id: int
    user_id: str
    name: str
    schedule_name: Optional[str] = None
    shift_start: Optional[str] = None
    shift_end: Optional[str] = None
    in_time: Optional[str] = None
    out_time: Optional[str] = None
    late_min: int = 0
    early_min: int = 0
    worked_min: int = 0
    status: str = "No Schedule"  # Present / Absent / Incomplete / Offday / No Schedule


class MonthlyReportRow(BaseModel):
    employee_id: int
    user_id: str
    name: str
    schedule_name: Optional[str] = None
    days_present: int = 0
    days_absent: int = 0
    worked_hours: float = 0.0
    late_min: int = 0
    early_min: int = 0


# ----------------------------
# App
# ----------------------------
app = FastAPI(title="TX628 Attendance API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ----------------------------
# Device helpers
# ----------------------------
def pull_logs_from_device() -> List[AttendanceRow]:
    zk = ZK(DEVICE_IP, port=DEVICE_PORT, timeout=10, force_udp=True, ommit_ping=True)
    conn = None
    try:
        conn = zk.connect()
        conn.disable_device()
        records = conn.get_attendance() or []
        out: List[AttendanceRow] = []

        for r in records:
            ts = r.timestamp
            if isinstance(ts, datetime):
                ts_str = ts.strftime("%Y-%m-%d %H:%M:%S")
            else:
                ts_str = str(ts)

            out.append(
                AttendanceRow(
                    user_id=str(r.user_id),
                    timestamp=ts_str,
                    status=getattr(r, "status", None),
                    punch=getattr(r, "punch", None),
                )
            )
        return out
    finally:
        try:
            if conn:
                conn.enable_device()
                conn.disconnect()
        except Exception:
            pass


# ----------------------------
# Report helpers
# ----------------------------
def _parse_dt(ts: str) -> Optional[datetime]:
    try:
        return datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def _weekday_flag(schedule: Schedule, d: datetime) -> bool:
    wd = d.weekday()  # Mon=0..Sun=6
    if wd == 0: return bool(schedule.mon)
    if wd == 1: return bool(schedule.tue)
    if wd == 2: return bool(schedule.wed)
    if wd == 3: return bool(schedule.thu)
    if wd == 4: return bool(schedule.fri)
    if wd == 5: return bool(schedule.sat)
    return bool(schedule.sun)


def _shift_window(day: datetime, schedule: Schedule):
    st = datetime.strptime(schedule.start_time, "%H:%M").time()
    et = datetime.strptime(schedule.end_time, "%H:%M").time()

    shift_start = datetime.combine(day.date(), st)
    shift_end = datetime.combine(day.date(), et)

    if shift_end <= shift_start:  # overnight
        shift_end += timedelta(days=1)

    return shift_start, shift_end


def _collect_logs_for_window(db, user_id: str, start_dt: datetime, end_dt: datetime):
    buffer_before = timedelta(hours=6)
    buffer_after = timedelta(hours=6)

    start_s = (start_dt - buffer_before).strftime("%Y-%m-%d %H:%M:%S")
    end_s = (end_dt + buffer_after).strftime("%Y-%m-%d %H:%M:%S")

    rows = (
        db.query(AttendanceLog)
        .filter(AttendanceLog.user_id == user_id)
        .filter(AttendanceLog.timestamp >= start_s)
        .filter(AttendanceLog.timestamp <= end_s)
        .order_by(AttendanceLog.timestamp.asc())
        .all()
    )

    dts = []
    for r in rows:
        dt = _parse_dt(r.timestamp)
        if dt:
            dts.append(dt)
    return dts


def _daily_row_for_employee(db, emp: Employee, day: datetime) -> DailyReportRow:
    if not emp.schedule:
        return DailyReportRow(employee_id=emp.id, user_id=emp.user_id, name=emp.name, status="No Schedule")

    sch = emp.schedule

    if not _weekday_flag(sch, day):
        return DailyReportRow(
            employee_id=emp.id, user_id=emp.user_id, name=emp.name,
            schedule_name=sch.name, status="Offday"
        )

    shift_start, shift_end = _shift_window(day, sch)
    logs = _collect_logs_for_window(db, emp.user_id, shift_start, shift_end)

    if not logs:
        return DailyReportRow(
            employee_id=emp.id, user_id=emp.user_id, name=emp.name,
            schedule_name=sch.name,
            shift_start=shift_start.strftime("%Y-%m-%d %H:%M:%S"),
            shift_end=shift_end.strftime("%Y-%m-%d %H:%M:%S"),
            status="Absent"
        )

    in_dt = logs[0]
    out_dt = logs[-1]

    worked_min = max(0, int((out_dt - in_dt).total_seconds() // 60))

    late_grace = timedelta(minutes=int(sch.late_grace_min or 0))
    early_grace = timedelta(minutes=int(sch.early_grace_min or 0))

    late_min = max(0, int((in_dt - (shift_start + late_grace)).total_seconds() // 60))
    early_min = max(0, int(((shift_end - early_grace) - out_dt).total_seconds() // 60))

    status = "Present"
    if len(logs) == 1 or worked_min < 5:
        status = "Incomplete"

    return DailyReportRow(
        employee_id=emp.id,
        user_id=emp.user_id,
        name=emp.name,
        schedule_name=sch.name,
        shift_start=shift_start.strftime("%Y-%m-%d %H:%M:%S"),
        shift_end=shift_end.strftime("%Y-%m-%d %H:%M:%S"),
        in_time=in_dt.strftime("%Y-%m-%d %H:%M:%S"),
        out_time=out_dt.strftime("%Y-%m-%d %H:%M:%S"),
        late_min=late_min,
        early_min=early_min,
        worked_min=worked_min,
        status=status,
    )


# ----------------------------
# Core endpoints
# ----------------------------
@app.get("/health")
def health():
    return {"ok": True, "device_ip": DEVICE_IP, "device_port": DEVICE_PORT, "db": DB_PATH}


@app.post("/sync")
def sync_now():
    rows = pull_logs_from_device()
    db = SessionLocal()
    try:
        existing = set(db.query(AttendanceLog.user_id, AttendanceLog.timestamp).all())
        new_count = 0

        for row in rows:
            key = (row.user_id, row.timestamp)
            if key not in existing:
                db.add(
                    AttendanceLog(
                        user_id=row.user_id,
                        timestamp=row.timestamp,
                        status=row.status,
                        punch=row.punch,
                    )
                )
                existing.add(key)
                new_count += 1

        db.commit()
        total = db.query(AttendanceLog).count()
        return {"synced": True, "new_records": new_count, "total_records": total}
    finally:
        db.close()


@app.get("/logs", response_model=List[AttendanceRow])
def get_logs(limit: int = 500):
    db = SessionLocal()
    try:
        rows = (
            db.query(AttendanceLog)
            .order_by(AttendanceLog.timestamp.desc())
            .limit(limit)
            .all()
        )
        return [AttendanceRow(user_id=r.user_id, timestamp=r.timestamp, status=r.status, punch=r.punch) for r in rows]
    finally:
        db.close()


# ----------------------------
# Employees
# ----------------------------
@app.get("/employees", response_model=List[EmployeeOut])
def list_employees():
    db = SessionLocal()
    try:
        return db.query(Employee).order_by(Employee.name.asc()).all()
    finally:
        db.close()


@app.post("/employees", response_model=EmployeeOut)
def create_employee(payload: EmployeeCreate):
    db = SessionLocal()
    try:
        emp = Employee(user_id=payload.user_id.strip(), name=payload.name.strip())
        db.add(emp)
        db.commit()
        db.refresh(emp)
        return emp
    finally:
        db.close()


@app.delete("/employees/{employee_id}")
def delete_employee(employee_id: int):
    db = SessionLocal()
    try:
        emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if emp:
            db.delete(emp)
            db.commit()
        return {"ok": True}
    finally:
        db.close()


@app.put("/employees/{employee_id}/schedule", response_model=EmployeeOut)
def assign_schedule(employee_id: int, payload: AssignSchedule):
    db = SessionLocal()
    try:
        emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not emp:
            return {"error": "Employee not found"}
        emp.schedule_id = payload.schedule_id
        db.commit()
        db.refresh(emp)
        return emp
    finally:
        db.close()


# ----------------------------
# Schedules
# ----------------------------
@app.get("/schedules", response_model=List[ScheduleOut])
def list_schedules():
    db = SessionLocal()
    try:
        return db.query(Schedule).order_by(Schedule.name.asc()).all()
    finally:
        db.close()


@app.post("/schedules", response_model=ScheduleOut)
def create_schedule(payload: ScheduleCreate):
    db = SessionLocal()
    try:
        sch = Schedule(**payload.model_dump())
        db.add(sch)
        db.commit()
        db.refresh(sch)
        return sch
    finally:
        db.close()


@app.delete("/schedules/{schedule_id}")
def delete_schedule(schedule_id: int):
    db = SessionLocal()
    try:
        sch = db.query(Schedule).filter(Schedule.id == schedule_id).first()
        if sch:
            db.delete(sch)
            db.commit()
        return {"ok": True}
    finally:
        db.close()


# ----------------------------
# Reports endpoints
# ----------------------------
@app.get("/report/daily", response_model=List[DailyReportRow])
def report_daily(date_str: str):
    day = datetime.strptime(date_str, "%Y-%m-%d")
    db = SessionLocal()
    try:
        emps = db.query(Employee).order_by(Employee.name.asc()).all()
        rows = []
        for emp in emps:
            if emp.schedule_id:
                emp.schedule = db.query(Schedule).filter(Schedule.id == emp.schedule_id).first()
            rows.append(_daily_row_for_employee(db, emp, day))
        return rows
    finally:
        db.close()


@app.get("/report/monthly", response_model=List[MonthlyReportRow])
def report_monthly(month: str):
    month_start = datetime.strptime(month + "-01", "%Y-%m-%d")
    month_end = datetime(month_start.year + 1, 1, 1) if month_start.month == 12 else datetime(month_start.year, month_start.month + 1, 1)

    db = SessionLocal()
    try:
        emps = db.query(Employee).order_by(Employee.name.asc()).all()

        days = []
        d = month_start
        while d < month_end:
            days.append(d)
            d += timedelta(days=1)

        out: List[MonthlyReportRow] = []

        for emp in emps:
            sch = db.query(Schedule).filter(Schedule.id == emp.schedule_id).first() if emp.schedule_id else None

            total_worked = 0
            total_late = 0
            total_early = 0
            present = 0
            absent = 0

            for day in days:
                emp.schedule = sch
                row = _daily_row_for_employee(db, emp, day)
                if row.status == "Present":
                    present += 1
                    total_worked += row.worked_min
                    total_late += row.late_min
                    total_early += row.early_min
                elif row.status == "Absent":
                    absent += 1

            out.append(
                MonthlyReportRow(
                    employee_id=emp.id,
                    user_id=emp.user_id,
                    name=emp.name,
                    schedule_name=sch.name if sch else None,
                    days_present=present,
                    days_absent=absent,
                    worked_hours=round(total_worked / 60.0, 2),
                    late_min=total_late,
                    early_min=total_early,
                )
            )

        return out
    finally:
        db.close()
## venv\Scripts\activate # uvicorn main:app --reload --port 8000