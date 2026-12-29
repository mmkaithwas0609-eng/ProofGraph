// Values the frontend shares with the team. Change them here only.

// Values sent as ?build= on Territory. Agree these strings with Members 2 and 4.
export const BUILDS = ['Drone build', 'AMR build', '3D-printer farm', 'Factory automation'];

// Section 7 of the build plan.
export const RULES = {
  confirmed: 0.85,
  probable: 0.5,
  mergeProbability: 0.9,
  mergePoints: 2,
  targetMatchRate: 0.95,
  targetFalseMergeRate: 0.01,
};

export const RECORD_TYPES = {
  order: ['order', 'orders'],
  enquiry: ['enquiry', 'enquiries'],
  session: ['web session', 'web sessions'],
  gst: ['GST record', 'GST records'],
  udyam: ['Udyam record', 'Udyam records'],
  tender: ['tender', 'tenders'],
  job: ['job post', 'job posts'],
  buyer: ['government buyer', 'government buyers'],
};
