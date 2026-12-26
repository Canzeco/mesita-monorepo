// A test names the module whole, with typeof import().
export const ping = (): number => pong();
export const pong = (): number => ping();
