from typing import List, Optional, Literal
from pydantic import BaseModel, Field

DepartmentType = Literal["District Authority", "IMD / Weather", "Rescue / NDRF-SDRF"]
DisasterType = Literal["Flood", "Cyclone", "Heatwave"]
SeverityType = Literal["Low", "Medium", "High"]
AlertStatusType = Literal["Draft", "Authority Review", "Approved", "Published"]
HouseholdStatusType = Literal[
    "Confirmed Safe", "Assistance Required", "No Response", "Not Yet Contacted"
]
TaskStatusType = Literal["Pending", "Accepted", "In Progress", "Completed"]
PriorityType = Literal["Critical", "High", "Medium", "Low"]


class LoginInput(BaseModel):
    email: str = Field(..., min_length=4, max_length=160)
    password: str = Field(..., min_length=4, max_length=128)


class PublicCheckinInput(BaseModel):
    status: Literal["Confirmed Safe", "Assistance Required"]
    household_code: str = Field(default="", max_length=40)
    sender_name: str = Field(default="Village Resident", min_length=1, max_length=120)
    phone: str = Field(default="", max_length=30)
    village: str = Field(default="Kaveripuram", min_length=2, max_length=100)
    need_tag: str = Field(default="", max_length=80)
    message: str = Field(default="", max_length=500)
    channel: str = Field(default="Citizen Website", max_length=60)
    alert_id: Optional[int] = None


class PublicReportInput(BaseModel):
    reporter_name: str = Field(default="Village Resident", min_length=1, max_length=100)
    phone: str = Field(default="", max_length=30)
    village: str = Field(default="Kaveripuram", min_length=2, max_length=100)
    area: str = Field(default="Coastal Delta Zone", min_length=2, max_length=100)
    lat: float = Field(default=16.512, ge=-90, le=90)
    lng: float = Field(default=81.524, ge=-180, le=180)
    description: str = Field(..., min_length=4, max_length=1200)
    reported_category: str = Field(default="", max_length=60)


class IVRCallInput(BaseModel):
    caller_phone: str = Field(..., min_length=6, max_length=30)
    caller_name: str = Field(default="Village Caller", max_length=100)
    household_code: str = Field(default="", max_length=40)
    village: str = Field(default="Kaveripuram", max_length=100)
    helpline_number: Literal["1077", "112"] = "1077"
    language: Literal["English", "Telugu", "Hindi"] = "Telugu"
    keypress_choice: Literal["1", "2", "3", "0"]
    notes: str = Field(default="", max_length=400)


class OfflinePacketItem(BaseModel):
    packet_id: str = Field(..., min_length=4, max_length=80)
    sender_name: str = Field(default="Village Resident", min_length=1, max_length=120)
    household_code: str = Field(default="", max_length=40)
    phone: str = Field(default="", max_length=30)
    village: str = Field(default="Kaveripuram", min_length=2, max_length=100)
    area: str = Field(default="Coastal Delta Zone", max_length=100)
    lat: float = Field(default=16.512, ge=-90, le=90)
    lng: float = Field(default=81.524, ge=-180, le=180)
    signal_status: Literal["Confirmed Safe", "Assistance Required", "Hazard Report"]
    need_tag: str = Field(default="", max_length=80)
    message: str = Field(default="", max_length=500)
    channel: str = Field(default="Offline Queue", max_length=60)
    hop_path: str = Field(default="Device -> Authority Server", max_length=250)
    relayed_by: str = Field(default="", max_length=120)
    checksum: str = Field(default="", max_length=32)
    origin_created_at: str = Field(default="", max_length=60)


class OfflineRelaySyncInput(BaseModel):
    packets: List[OfflinePacketItem] = Field(..., min_length=1, max_length=50)


class OfflinePacketStatusUpdate(BaseModel):
    status: Literal["Received", "Acknowledged", "Dispatched"]


class HelplineCallStatusUpdate(BaseModel):
    status: Literal["Logged", "Callback Completed", "Dispatched"]


class HouseholdCreate(BaseModel):
    head_name: str = Field(..., min_length=2, max_length=120)
    age: int = Field(default=40, ge=1, le=120)
    address: str = Field(..., min_length=3, max_length=250)
    village: str = Field(..., min_length=2, max_length=100)
    area: str = Field(..., min_length=2, max_length=100)
    phone: str = Field(..., min_length=6, max_length=30)
    members_count: int = Field(default=1, ge=1, le=30)
    vulnerability_indicators: List[str] = Field(default_factory=list)
    location_risk: str = Field(default="Moderate")
    response_status: HouseholdStatusType = "Not Yet Contacted"
    assistance_need: str = ""
    lat: float = Field(default=16.512, ge=-90, le=90)
    lng: float = Field(default=81.524, ge=-180, le=180)
    notes: str = ""


class HouseholdUpdate(BaseModel):
    head_name: Optional[str] = None
    age: Optional[int] = Field(default=None, ge=1, le=120)
    address: Optional[str] = None
    village: Optional[str] = None
    area: Optional[str] = None
    phone: Optional[str] = None
    members_count: Optional[int] = Field(default=None, ge=1, le=30)
    vulnerability_indicators: Optional[List[str]] = None
    location_risk: Optional[str] = None
    response_status: Optional[HouseholdStatusType] = None
    assistance_need: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    notes: Optional[str] = None


class HouseholdResponseInput(BaseModel):
    status: HouseholdStatusType
    alert_id: Optional[int] = None
    response_channel: str = "Citizen Website"
    message: str = ""
    updated_by: str = "Citizen"


class AlertCreate(BaseModel):
    title: str = Field(..., min_length=4, max_length=160)
    disaster_type: DisasterType
    severity: SeverityType
    area: str = Field(..., min_length=2, max_length=100)
    village: str = Field(default="All Villages", max_length=100)
    description: str = Field(..., min_length=8, max_length=1500)
    emergency_instructions: str = Field(..., min_length=8, max_length=1500)
    validity_hours: int = Field(default=24, ge=1, le=168)
    created_by: str = "Authority Officer"


class AlertTransition(BaseModel):
    target_status: AlertStatusType
    officer_name: str = ""


class CitizenReportCreate(BaseModel):
    reporter_name: str = Field(..., min_length=2, max_length=100)
    reporter_role: str = "Citizen"
    phone: str = ""
    village: str = Field(..., min_length=2, max_length=100)
    area: str = Field(..., min_length=2, max_length=100)
    lat: float = Field(default=16.512, ge=-90, le=90)
    lng: float = Field(default=81.524, ge=-180, le=180)
    description: str = Field(..., min_length=5, max_length=1200)
    reported_category: str = ""


class ReportVerifyInput(BaseModel):
    verification_status: Literal["Pending", "Verified", "Dismissed", "Merged"]


class AnalyzeTextInput(BaseModel):
    description: str = Field(..., min_length=3, max_length=1500)
    village: str = "Kaveripuram"
    area: str = "Coastal Delta Zone"


class TranslateInput(BaseModel):
    text: str = Field(..., min_length=3, max_length=2000)
    target_language: Literal["English", "Telugu", "Hindi"]
    human_reviewed: bool = False


class VolunteerTaskCreate(BaseModel):
    household_id: Optional[int] = None
    report_id: Optional[int] = None
    alert_id: Optional[int] = None
    title: str = Field(..., min_length=4, max_length=160)
    location: str = Field(..., min_length=3, max_length=200)
    area: str = Field(..., min_length=2, max_length=100)
    assistance_description: str = Field(..., min_length=5, max_length=1000)
    priority: PriorityType = "High"
    assigned_volunteer_id: Optional[int] = None


class VolunteerTaskUpdate(BaseModel):
    status: Optional[TaskStatusType] = None
    assigned_volunteer_id: Optional[int] = None
    follow_up_notes: Optional[str] = None
    household_status_update: Optional[HouseholdStatusType] = None
    updated_by: str = "Rescue Team"
