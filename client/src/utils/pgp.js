import * as openpgp from "openpgp";

const LS_PREFIX = "sc";
const lsKey = (u, k) => `${LS_PREFIX}:${u}:${k}`;

export async function generateKeyPair(username, passphrase) {
  const { privateKey, publicKey } = await openpgp.generateKey({
    type: "rsa",
    rsaBits: 3072,
    userIDs: [{ name: username }],
    passphrase,
    format: "armored",
  });
  localStorage.setItem(lsKey(username, "priv"), privateKey);
  localStorage.setItem(lsKey(username, "pub"), publicKey);
  return { privateKey, publicKey };
}

export function hasLocalPrivateKey(username) {
  return !!localStorage.getItem(lsKey(username, "priv"));
}

export function getLocalPublicKey(username) {
  return localStorage.getItem(lsKey(username, "pub"));
}

export async function loadDecryptedPrivateKey(username, passphrase) {
  const armoredPriv = localStorage.getItem(lsKey(username, "priv"));
  if (!armoredPriv) throw new Error("NO_LOCAL_PRIVATE_KEY");
  const privKey = await openpgp.readPrivateKey({ armoredKey: armoredPriv });
  const decPriv = await openpgp.decryptKey({ privateKey: privKey, passphrase });
  return decPriv;
}

export async function makeAesKey(algorithm = "aes256") {
  const size = algorithm === "aes128" ? 16 : algorithm === "aes192" ? 24 : 32;
  const key = new Uint8Array(size);
  const cryptoObj =
    (typeof window !== "undefined" && window.crypto) ||
    (globalThis && globalThis.crypto);
  if (!cryptoObj || !cryptoObj.getRandomValues) {
    throw new Error("Secure RNG not available");
  }
  cryptoObj.getRandomValues(key);
  return key;
}

export async function encryptWithAesKey(
  plaintext,
  armoredPublicKeys,
  aesKey,
  algorithm = "aes256"
) {
  const keys = await Promise.all(
    armoredPublicKeys.map((k) => openpgp.readKey({ armoredKey: k }))
  );
  const message = await openpgp.createMessage({ text: plaintext });
  const ciphertext = await openpgp.encrypt({
    message,
    encryptionKeys: keys,
    sessionKey: { data: aesKey, algorithm },
    format: "armored",
  });
  return ciphertext;
}

export async function decryptAndExtractAes(ciphertext, decryptedPrivateKey) {
  const message = await openpgp.readMessage({ armoredMessage: ciphertext });
  const [sk] = await openpgp.decryptSessionKeys({
    message,
    decryptionKeys: decryptedPrivateKey,
  });
  const { data } = await openpgp.decrypt({
    message,
    sessionKeys: [sk],
    format: "utf8",
  });
  return { plaintext: data, aesKey: sk.data, algorithm: sk.algorithm };
}
