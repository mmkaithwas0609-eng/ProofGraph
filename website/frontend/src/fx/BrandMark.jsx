// The logo, alive: the coloured sources circle in and the answer in the middle is white.
const ORBIT = ['#ff4655', '#ff9142', '#ffd166', '#ff86be', '#ae7bff'];

export default function BrandMark() {
  return (
    <svg className="brand-live" viewBox="0 0 44 44" width="38" height="38" aria-hidden="true">
      <g className="brand-ring">
        {ORBIT.map((c, i) => (
          <path key={c} d="M22 3a19 19 0 0 1 16.2 9" stroke={c} transform={`rotate(${i * 72} 22 22)`} pathLength="1" />
        ))}
      </g>
      <g className="brand-dots">
        {ORBIT.map((c, i) => (
          <circle key={c} cx="22" cy="7.5" r="1.7" fill={c} transform={`rotate(${i * 72 + 36} 22 22)`} />
        ))}
      </g>
      <circle className="brand-core" cx="22" cy="22" r="11" />
      <path className="brand-tick" d="m16.8 22.4 3.7 3.7 6.9-7.7" pathLength="1" />
    </svg>
  );
}
