// Spec 005 FR-023: the timing check has an address of its own, outside the exhibition pages (plan, "Timing check").
const TIMING_CHECK_PATH = /^\/timing-check\/?$/;

export const isTimingCheckPath = (pathname: string): boolean => TIMING_CHECK_PATH.test(pathname);
