export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl"
      style={{
        width: size,
        height: size,
        background: "linear-gradient(135deg, #2563eb 0%, #0f766e 100%)",
        boxShadow: "0 2px 6px rgba(15, 23, 42, 0.12)",
      }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.58)}
        height={Math.round(size * 0.58)}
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
    </span>
  );
}
