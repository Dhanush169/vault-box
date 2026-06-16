import { createClient, SupabaseClient } from "@supabase/supabase-js";

let _supabase: SupabaseClient | null = null;
let _bucket: string | null = null;

function getClient(): { supabase: SupabaseClient; bucket: string } {
  if (_supabase && _bucket) return { supabase: _supabase, bucket: _bucket };

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  const bucket = process.env.SUPABASE_BUCKET || "vaultbox";

  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_KEY. Add them to your .env file."
    );
  }

  _supabase = createClient(url, key);
  _bucket = bucket;

  return { supabase: _supabase, bucket: _bucket };
}

export async function uploadFile(
  key: string,
  buffer: Buffer,
  contentType: string,
  upsert = false
): Promise<void> {
  const { supabase, bucket } = getClient();
  const { error } = await supabase.storage
    .from(bucket)
    .upload(key, buffer, {
      contentType,
      upsert,
    });

  if (error) {
    console.error("Supabase upload error:", error);
    throw new Error(`Upload failed: ${error.message}`);
  }
}

export async function deleteFile(key: string): Promise<void> {
  const { supabase, bucket } = getClient();
  const { error } = await supabase.storage.from(bucket).remove([key]);

  if (error) {
    // Ignore "not found" errors during deletion
    if (error.message?.includes("not found") || error.message?.includes("Not Found")) return;
    console.error("Supabase delete error:", error);
    throw error;
  }
}

export async function getPresignedUrl(
  key: string,
  filename: string,
  expiresIn = 3600
): Promise<string> {
  const { supabase, bucket } = getClient();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(key, expiresIn, {
      download: filename,
    });

  if (error || !data?.signedUrl) {
    console.error("Supabase signed URL error:", error);
    throw new Error(`Failed to generate download URL: ${error?.message}`);
  }

  return data.signedUrl;
}

export async function getPresignedViewUrl(
  key: string,
  contentType: string,
  expiresIn = 3600
): Promise<string> {
  const { supabase, bucket } = getClient();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(key, expiresIn);

  if (error || !data?.signedUrl) {
    console.error("Supabase view URL error:", error);
    throw new Error(`Failed to generate view URL: ${error?.message}`);
  }

  return data.signedUrl;
}

/**
 * Downloads a file from Supabase storage as a Buffer.
 * Used when we need to decrypt the file server-side before sending to the client.
 */
export async function downloadFile(key: string): Promise<Buffer> {
  const { supabase, bucket } = getClient();
  const { data, error } = await supabase.storage.from(bucket).download(key);

  if (error || !data) {
    console.error("Supabase download error:", error);
    throw new Error(`Failed to download file: ${error?.message}`);
  }

  // Supabase returns a Blob; convert to Buffer
  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Returns a Readable stream for a file in Supabase storage.
 */
export async function downloadFileStream(key: string): Promise<ReadableStream<Uint8Array>> {
  const { supabase, bucket } = getClient();
  const { data, error } = await supabase.storage.from(bucket).download(key);

  if (error || !data) {
    console.error("Supabase download error:", error);
    throw new Error(`Failed to download file stream: ${error?.message}`);
  }

  return data.stream();
}
