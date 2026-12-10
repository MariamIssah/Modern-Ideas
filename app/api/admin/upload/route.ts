import { randomUUID } from "node:crypto";
import { apiError, isSameOriginRequest, requireAdmin } from "../../../lib/admin-api";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Upload request must come from this website." }, { status: 403 });
  }
  const unauthorized = await requireAdmin();
  if (unauthorized) return unauthorized;

  try {
    const formData = await request.formData();
    const file = formData.get("image");
    if (!(file instanceof File)) {
      return Response.json({ error: "Choose a cover image to upload." }, { status: 400 });
    }

    const extension = allowedTypes.get(file.type);
    if (!extension) {
      return Response.json({ error: "Cover image must be JPG, PNG or WebP." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_IMAGE_SIZE) {
      return Response.json({ error: "Cover image must be smaller than 5 MB." }, { status: 400 });
    }

    const objectPath = `${randomUUID()}.${extension}`;
    const { url, serviceRoleKey } = {
      url: process.env.SUPABASE_URL?.replace(/\/+$/, ""),
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
    if (!url || !serviceRoleKey) {
      throw new Error("Supabase is not configured for image uploads.");
    }

    const uploaded = await fetch(`${url}/storage/v1/object/book-covers/${objectPath}`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": file.type,
        "x-upsert": "false",
      },
      body: await file.arrayBuffer(),
    });
    if (!uploaded.ok) {
      throw new Error(`Cover upload failed (${uploaded.status}): ${await uploaded.text()}`);
    }

    return Response.json(
      { image: `${url}/storage/v1/object/public/book-covers/${objectPath}` },
      { status: 201 },
    );
  } catch (error) {
    return apiError(error);
  }
}
