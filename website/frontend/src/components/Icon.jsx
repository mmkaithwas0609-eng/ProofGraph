const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 4.5 4.5',
  territory: 'M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  leads: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  accuracy: 'M5 20V11m7 9V4m7 16v-6',
  review: 'M4 7h13m-4-4 4 4-4 4M20 17H7m4-4-4 4 4 4',
  privacy: 'M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6zm-3 9 2 2 4-4',
  import: 'M12 3v12m-5-5 5 5 5-5M4 21h16',
  roadmap: 'M5 21V4m0 1h11l-2 4 2 4H5',
  dashboard: 'M4 4h7v7H4zm9 0h7v4h-7zm0 7h7v9h-7zm-9 3h7v6H4z',
  ask: 'M12 18h.01M9.1 9a3 3 0 1 1 5.8 1c-.6 1-2.9 1.5-2.9 4m0-10a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  models: 'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-5 3v4',
  pipeline: 'M3 7h5l4 10h9M3 17h5l1.5-3.7M13.5 10.7 15 7h6m-3-3 3 3-3 3m0 4 3 3-3 3',
  scoring: 'M3 20h18M4 17c7 0 6-12 16-12',
  confidence: 'M3 4v16h18M6 7c3 7 7 9 14 10',
  graph:
    'M12 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM5.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm13 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM10.8 9.2l-4 6m6.4-6 4 6M8 17.5h8',
  segments: 'M12 3v9h9a9 9 0 1 1-9-9zm4 .8A9 9 0 0 1 20.2 8H16z',
  alerts: 'M12 4a6 6 0 0 0-6 6c0 5-2 6-2 7h16c0-1-2-2-2-7a6 6 0 0 0-6-6zm-2 16.5h4',
  simulator: 'M4 7h8m5 0h3M4 17h3m5 0h8M14.5 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm-5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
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
