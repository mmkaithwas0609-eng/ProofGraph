// The ProofGraph logo: the red tile with the joined-records mark.
export default function LogoMark({ size = 32 }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <rect width="120" height="120" rx="26" fill="#C8102E" />
      <path d="M27 62 L48 82 L80 43" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="87" cy="34" r="11" fill="none" stroke="#fff" strokeWidth="7.5" />
      <circle cx="27" cy="62" r="11.5" fill="#fff" />
      <circle cx="48" cy="82" r="11.5" fill="#fff" />
    </svg>
  );
}
