/** A request's work; `isCurrent` says whether the page is still in the state the work started in. */
export type PageWork = (isCurrent: () => boolean) => Promise<void>;

/**
 * Spec 009 FR-001, FR-003, FR-004: the sign-in page's state, which `change()` moves on whenever the step or the email
 * changes, and how its requests run. An answer that comes after a change applies to nothing (spec, "Edge cases").
 */
export const createPageState = () => {
  let state = 0;
  // The state a code request runs for; null while none runs.
  let sendingFor: number | null = null;
  let isChecking = false;

  const isCurrentFor = (startedFor: number) => () => state === startedFor;

  return {
    change: () => {
      state += 1;
    },

    /**
     * A code request, dropped while one runs for the same state: it would ask the same again, and its answer, such as
     * the service's refusal of a code asked too soon, could replace the first one's (FR-001). After a change it runs.
     */
    runSend: async (work: PageWork) => {
      const startedFor = state;
      if (sendingFor === startedFor) return;
      sendingFor = startedFor;
      try {
        await work(isCurrentFor(startedFor));
      } finally {
        if (sendingFor === startedFor) sendingFor = null;
      }
    },

    /**
     * A code check, dropped while any check runs, whatever the state: two checks would share the one `/me` answer, and
     * an earlier check's refusal ends the sign-in in this browser (FR-004), a later check's included. A second submit
     * of the same code would also end as wrong (FR-003).
     */
    runCheck: async (work: PageWork) => {
      if (isChecking) return;
      isChecking = true;
      try {
        await work(isCurrentFor(state));
      } finally {
        isChecking = false;
      }
    },
  };
};
