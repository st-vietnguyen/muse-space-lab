import { HealthState } from "./enums/index.js";

export const HEALTH_TIMEOUT_MS = 3000;

export type HealthBody = { status: HealthState; database: HealthState };

export type HealthAnswer = { statusCode: number; body: HealthBody };

const OK_ANSWER: HealthAnswer = { statusCode: 200, body: { status: HealthState.Ok, database: HealthState.Ok } };

const UNAVAILABLE_ANSWER: HealthAnswer = {
  statusCode: 503,
  body: { status: HealthState.Unavailable, database: HealthState.Unavailable },
};

export const checkHealth = async (pingDatabase: () => Promise<unknown>, timeoutMs: number): Promise<HealthAnswer> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<HealthAnswer>((resolve) => {
    timer = setTimeout(() => resolve(UNAVAILABLE_ANSWER), timeoutMs);
  });
  // The ping settles into an answer either way, so a rejection after the timer won is caught here.
  // `async` turns a synchronous throw of the ping into a rejection too.
  const ping = (async () => pingDatabase())().then(
    () => OK_ANSWER,
    () => UNAVAILABLE_ANSWER,
  );
  try {
    return await Promise.race([ping, timeout]);
  } finally {
    clearTimeout(timer);
  }
};
