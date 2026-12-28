const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 4.5 4.5',
  territory: 'M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  leads: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  accuracy: 'M5 20V11m7 9V4m7 16v-6',
  review: 'M4 7h13m-4-4 4 4-4 4M20 17H7m4-4-4 4 4 4',
  privacy: 'M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6zm-3 9 2 2 4-4',
  import: 'M12 3v12m-5-5 5 5 5-5M4 21h16',
  roadmap: 'M5 21V4m0 1h11l-2 4 2 4H5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export default function Icon({ name }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
