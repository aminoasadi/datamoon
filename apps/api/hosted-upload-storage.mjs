import { createHmac } from "node:crypto";

export const hostedUploadsEnabled = process.env.VERCEL_ENV === "production" &&
  process.env.DATAMOON_NEON_UPLOADS === "1";
export const uploadDatabase = "datamoon_uploads";
export const writerRole = "datamoon_upload_writer";
export const readerRole = "datamoon_upload_reader";

export function hostedUploadStorage() {
  const directUrl = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING;
  const key = process.env.DATAMOON_KEY;
  if (!directUrl || !/^[a-f0-9]{64}$/i.test(key ?? "")) {
    throw new Error("Hosted upload storage needs a direct Neon connection and DATAMOON_KEY.");
  }
  const owner = new URL(directUrl);
  const provision = new URL(owner);
  provision.pathname = `/${uploadDatabase}`;
  const login = username => {
    const url = new URL(provision);
    url.username = username;
    url.password = createHmac("sha256", Buffer.from(key, "hex")).update(`postgres-login:${username}`).digest("hex");
    return url;
  };
  return { owner, provision, writer: login(writerRole), reader: login(readerRole) };
}
