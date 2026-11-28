import { ArrowLeft } from "lucide-react";

export function BackToDashboard() {
  const isSSO = localStorage.getItem("sso_source") === "empcloud";
  if (!isSSO) return null;

  const returnUrl =
    localStorage.getItem("empcloud_return_url") || "https://app.pinakasolutions.io/dashboard";

  return (
    <a
      href={returnUrl}
      className="flex items-center gap-1.5 text-sm text-gray-500 transition-colors hover:text-gray-800"
    >
      <ArrowLeft className="h-4 w-4" />
      <span>Pinaka HR</span>
    </a>
  );
}
