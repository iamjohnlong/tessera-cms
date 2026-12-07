/**
 * WebAuthn ceremonies for Convex Auth's passkey method, without the React bindings: the server
 * sends options as JSON (binary fields base64url), the browser runs the ceremony, and the
 * credential goes back in the exact wire shape the passkey component validates.
 */

/** `PublicKeyCredentialCreationOptionsJSON`, as Convex Auth builds it. */
export interface PasskeyCreationOptions {
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { alg: number; type: "public-key" }[];
  timeout?: number;
  excludeCredentials?: PasskeyDescriptor[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

/** `PublicKeyCredentialRequestOptionsJSON`, as Convex Auth builds it. */
export interface PasskeyRequestOptions {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: PasskeyDescriptor[];
  userVerification?: UserVerificationRequirement;
}

interface PasskeyDescriptor {
  id: string;
  type: "public-key";
  transports?: string[];
}

export interface PasskeyRegistration {
  id: string;
  rawId: string;
  response: { clientDataJSON: string; attestationObject: string; transports?: string[] };
  clientExtensionResults: Record<string, never>;
  type: "public-key";
}

export interface PasskeyAssertion {
  id: string;
  rawId: string;
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
  clientExtensionResults: Record<string, never>;
  type: "public-key";
}

/** Whether this browser can create and use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

function toBase64url(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function descriptors(list: PasskeyDescriptor[] | undefined): PublicKeyCredentialDescriptor[] {
  return (list ?? []).map((descriptor) => ({
    id: fromBase64url(descriptor.id),
    type: descriptor.type,
    ...(descriptor.transports
      ? { transports: descriptor.transports as AuthenticatorTransport[] }
      : {}),
  }));
}

/** Runs a registration ceremony (`navigator.credentials.create`). Throws when cancelled. */
export async function createPasskey(options: PasskeyCreationOptions): Promise<PasskeyRegistration> {
  const credential = await navigator.credentials.create({
    publicKey: {
      rp: options.rp,
      user: { ...options.user, id: fromBase64url(options.user.id) },
      challenge: fromBase64url(options.challenge),
      pubKeyCredParams: options.pubKeyCredParams,
      excludeCredentials: descriptors(options.excludeCredentials),
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
      ...(options.authenticatorSelection
        ? { authenticatorSelection: options.authenticatorSelection }
        : {}),
      ...(options.attestation ? { attestation: options.attestation } : {}),
    },
  });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("No passkey was created");
  const response = credential.response as AuthenticatorAttestationResponse;
  const transports = response.getTransports?.();
  return {
    id: credential.id,
    rawId: toBase64url(credential.rawId),
    response: {
      clientDataJSON: toBase64url(response.clientDataJSON),
      attestationObject: toBase64url(response.attestationObject),
      ...(transports?.length ? { transports } : {}),
    },
    clientExtensionResults: {},
    type: "public-key",
  };
}

/** Runs an authentication ceremony (`navigator.credentials.get`). Throws when cancelled. */
export async function getPasskey(options: PasskeyRequestOptions): Promise<PasskeyAssertion> {
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: fromBase64url(options.challenge),
      allowCredentials: descriptors(options.allowCredentials),
      ...(options.rpId ? { rpId: options.rpId } : {}),
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
      ...(options.userVerification ? { userVerification: options.userVerification } : {}),
    },
  });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("No passkey was chosen");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toBase64url(credential.rawId),
    response: {
      clientDataJSON: toBase64url(response.clientDataJSON),
      authenticatorData: toBase64url(response.authenticatorData),
      signature: toBase64url(response.signature),
      ...(response.userHandle ? { userHandle: toBase64url(response.userHandle) } : {}),
    },
    clientExtensionResults: {},
    type: "public-key",
  };
}
