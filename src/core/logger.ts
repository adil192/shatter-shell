/** Where core reports states that should not happen */
export interface Logger {
    warn(message: string): void;
    error(message: string): void;
}
