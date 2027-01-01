export type HeaderPair = [string, string];

export interface AnywhereApi {
    codec: {
        utf8: { encode(text: string): Uint8Array; decode(bytes: Uint8Array): string };
        base64: { encode(bytes: Uint8Array): string; decode(text: string): Uint8Array };
        gzip: { decode(bytes: Uint8Array): Uint8Array };
        hex: { encode(bytes: Uint8Array): string };
    };
    crypto: {
        randomBytes(length: number): Uint8Array;
        sha256(bytes: Uint8Array): Uint8Array;
        hmacSHA256(key: Uint8Array, data: Uint8Array): Uint8Array;
        aesGCM: {
            encrypt(input: { key: Uint8Array; plaintext: Uint8Array; aad?: Uint8Array }): {
                nonce: Uint8Array;
                tag: Uint8Array;
                ciphertext: Uint8Array;
            };
            decrypt(input: {
                key: Uint8Array;
                nonce: Uint8Array;
                tag: Uint8Array;
                ciphertext: Uint8Array;
                aad?: Uint8Array;
            }): Uint8Array;
        };
    };
    params: {
        get(name: string): string | undefined;
        keys(): string[];
        all(): Record<string, string>;
    };
    store: {
        getString(key: string, onDisk?: boolean): string | undefined;
        get(key: string, onDisk?: boolean): Uint8Array | undefined;
        set(key: string, value: string | Uint8Array, onDisk?: boolean): void;
        delete(key: string, onDisk?: boolean): void;
        keys(onDisk?: boolean): string[];
    };
    log: {
        info(message: string): void;
        warning(message: string): void;
        error(message: string): void;
        debug(message: string): void;
    };
    http: {
        request(request: {
            url: string;
            method?: string;
            headers?: [string, string][] | Record<string, string>;
            body?: Uint8Array | string;
            redirect?: "follow" | "manual" | "error";
            timeout?: number;
        }): Promise<{
            status: number;
            headers: [string, string][];
            body: Uint8Array;
            url?: string;
        }>;
    };
    respond(response: {
        status: number;
        headers?: [string, string][];
        body?: Uint8Array | string;
    }): void;
    done(): void;
    exit(): void;
}

export interface AnywhereContext {
    phase: "request" | "response" | string;
    method: string;
    url: string;
    originalUrl?: string;
    status: number | null;
    headers: [string, string][];
    body: Uint8Array;
}

declare global {
    var Anywhere: AnywhereApi;
    var __PANEL_TOKEN_JSON__: string;
}
