import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: "#4f46e5",
          borderRadius: 40,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="118" height="118" viewBox="0 0 32 32" fill="none">
          <path
            d="M7 9.5h18l-1.8 14.5a2.8 2.8 0 0 1-2.8 2.5h-8.8A2.8 2.8 0 0 1 8.8 24L7 9.5Z"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="13" cy="19.5" r="2.7" fill="#FDE047" />
          <circle cx="19.4" cy="20.4" r="2.7" fill="#FDE047" />
          <circle cx="16.2" cy="14.2" r="2.5" fill="#FDE047" />
        </svg>
      </div>
    ),
    size,
  );
}
