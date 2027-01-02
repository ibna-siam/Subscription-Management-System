import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #2563eb 0%, #0f766e 100%)",
          borderRadius: "36px",
        }}
      >
        <svg
          width="112"
          height="112"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect x="3" y="4" width="11" height="6" rx="2.5" fill="#FFFFFF" />
          <rect
            x="10"
            y="10"
            width="11"
            height="6"
            rx="2.5"
            fill="#FFFFFF"
            fillOpacity="0.88"
          />
          <rect
            x="3"
            y="16"
            width="14"
            height="4"
            rx="2"
            fill="#CCFBF1"
            fillOpacity="0.92"
          />
        </svg>
      </div>
    ),
    { ...size },
  );
}
