import { useLocation } from "react-router-dom"

const titles: Record<string, string> = {
  "/": "Home",
  "/beneficiaries": "Beneficiaries",
  "/attendance": "Attendance",
  "/attendance/new": "New Attendance",
  "/students": "Students",
  "/payments": "Payments",
  "/payments/audit": "Payment Audit Trail",
  "/payments/reconciliation": "Reconciliation",
  "/payments/names": "Payment Names",
  "/me-stats": "M&E Stats",
  "/cases": "Case Management",
  "/analytics": "Monthly Report",
  "/profile": "Profile",
  "/manage-users": "Manage Users",
  "/logs": "Logs",
  "/settings": "Settings",
  "/settings/term": "Term Settings",
  "/settings/payments": "Payment Settings",
  "/settings/cohorts": "Cohort Settings",
  "/settings/me-stats": "M&E Stats Settings",
  "/settings/kobo": "Kobo Settings",
  "/settings/display": "Display Settings",
  "/kobo-review": "Kobo Review",
  "/kobo-enrolments": "Enrolment Holding List",
}

export function usePageTitle() {
  const { pathname } = useLocation()
  if (pathname.startsWith("/cases")) return "Case Management"
  if (pathname.startsWith("/beneficiaries/")) return "Beneficiaries"
  return titles[pathname] ?? "Home"
}
