"""Deterministic fake claims for developing W2 features before W1's adapter lands."""
from datetime import date, timedelta


REFERENCE_DATE = date(2026, 12, 28)


# Each item is (claim type, value, source type, age in days, confidence, state).
_ACCOUNTS = (
    (
        "DEMO-001", "Sahyadri Flight Systems", "Pune", "411045",
        (
            ("GSTIN", "27AAACA1234B1Z5", "gst", 18, 0.97, "Confirmed"),
            ("Product interest", "Flight controllers", "enquiry", 4, 0.72, "Probable"),
            ("Tender", "UAV flight-control units for a Pune pilot", "tender", 9, 0.78, "Probable"),
            ("Hiring", "Embedded flight-control engineer", "job_post", 22, 0.63, "Probable"),
            ("Product purchased", "BLDC motors, 900 KV", "order", 38, 0.91, "Confirmed"),
        ),
    ),
    (
        "DEMO-002", "Western BLDC Machines", "Pune", "411057",
        (
            ("GSTIN", "27AACCS5678D1Z2", "gst", 32, 0.96, "Confirmed"),
            ("Product interest", "BLDC motors, 48 V", "enquiry", 6, 0.69, "Probable"),
            ("Product purchased", "BLDC motors, 750 W", "order", 21, 0.93, "Confirmed"),
            ("Website activity", "Viewed BLDC motor catalogue", "web_session", 7, 0.58, "Probable"),
            ("Udyam registration", "Micro enterprise registration", "udyam", 84, 0.86, "Confirmed"),
        ),
    ),
    (
        "DEMO-003", "Mula Robotics Components", "Pune", "411038",
        (
            ("GSTIN", "27AAEPM2468K1Z4", "gst", 41, 0.95, "Confirmed"),
            ("Product interest", "Flight controllers and GPS modules", "enquiry", 13, 0.67, "Probable"),
            ("Tender", "Autonomous inspection drone spares", "tender", 17, 0.65, "Probable"),
            ("Product purchased", "Flight controllers", "order", 13, 0.88, "Confirmed"),
            ("Website activity", "Viewed navigation sensor listing", "web_session", 3, 0.61, "Probable"),
        ),
    ),
    (
        "DEMO-004", "Konkan Autonomy Labs", "Mumbai", "400076",
        (
            ("GSTIN", "27AAECK1357L1Z6", "gst", 27, 0.96, "Confirmed"),
            ("Product purchased", "Industrial BLDC motor, 1 kW", "order", 48, 0.90, "Confirmed"),
            ("Product interest", "Flight controller development kit", "enquiry", 12, 0.71, "Probable"),
            ("Hiring", "Motor-control firmware developer", "job_post", 31, 0.62, "Probable"),
            ("Website activity", "Compared motor driver boards", "web_session", 11, 0.54, "Probable"),
        ),
    ),
    (
        "DEMO-005", "Cauvery UAV Works", "Bengaluru", "560103",
        (
            ("GSTIN", "29AAEPC7531M1Z8", "gst", 14, 0.98, "Confirmed"),
            ("Product purchased", "Flight controller, Pixhawk-compatible", "order", 16, 0.94, "Confirmed"),
            ("Tender", "Survey drone control assemblies", "tender", 8, 0.75, "Probable"),
            ("Product interest", "High-torque BLDC motors", "enquiry", 5, 0.73, "Probable"),
            ("Udyam registration", "Small enterprise registration", "udyam", 120, 0.84, "Probable"),
        ),
    ),
    (
        "DEMO-006", "Sabarmati Motor Controls", "Ahmedabad", "380015",
        (
            ("GSTIN", "24AAECS8642N1Z3", "gst", 24, 0.97, "Confirmed"),
            ("Product purchased", "BLDC motor controller, 48 V", "order", 29, 0.92, "Confirmed"),
            ("Product interest", "Brushless DC motors, 500 W", "enquiry", 15, 0.68, "Probable"),
            ("Hiring", "Electronics test technician", "job_post", 19, 0.59, "Probable"),
            ("Website activity", "Downloaded motor selection guide", "web_session", 9, 0.55, "Probable"),
        ),
    ),
    (
        "DEMO-007", "Deccan Aero Electronics", "Hyderabad", "500081",
        (
            ("GSTIN", "36AAECD9753P1Z7", "gst", 35, 0.96, "Confirmed"),
            ("Tender", "Flight-control electronics for a research UAV", "tender", 12, 0.73, "Probable"),
            ("Product purchased", "Flight controller and telemetry set", "order", 44, 0.89, "Confirmed"),
            ("Product interest", "Low-noise BLDC motor pair", "enquiry", 23, 0.64, "Probable"),
            ("Udyam registration", "Micro enterprise registration", "udyam", 93, 0.87, "Confirmed"),
        ),
    ),
    (
        "DEMO-008", "Capital Drone Integrators", "Delhi", "110020",
        (
            ("GSTIN", "07AAECC4826Q1Z9", "gst", 52, 0.95, "Confirmed"),
            ("Product interest", "Flight controllers for mapping drones", "enquiry", 34, 0.61, "Probable"),
            ("Tender", "Drone payload and control integration", "tender", 28, 0.69, "Probable"),
            ("Website activity", "Old visit to flight-controller listings", "web_session", 190, 0.18, "Stale"),
            ("Hiring", "UAV systems integration engineer", "job_post", 46, 0.52, "Probable"),
        ),
    ),
)


def get_claims():
    """Return 40 fake claim rows using the W2/W1 handoff contract."""
    claims = []
    for account_id, account_name, city, pin, items in _ACCOUNTS:
        for claim_type, value, source_type, age_days, confidence, state in items:
            claims.append(
                {
                    "claim_id": f"DEMO-CLAIM-{len(claims) + 1:03d}",
                    "account_id": account_id,
                    "account_name": account_name,
                    "claim_type": claim_type,
                    "value": value,
                    "source_type": source_type,
                    "observed_at": (REFERENCE_DATE - timedelta(days=age_days)).isoformat(),
                    "age_days": age_days,
                    "confidence": confidence,
                    "state": state,
                    "city": city,
                    "pin": pin,
                }
            )
    return claims
