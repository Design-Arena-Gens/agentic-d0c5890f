import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, RawReferenceImage } from "@google/genai";

type GenerateRequest = {
  prompt?: string;
  negativePrompt?: string;
  aspectRatio?: string;
  baseImage?: string;
};

const GENERATE_MODEL =
  process.env.GOOGLE_IMAGE_GENERATE_MODEL ?? "imagen-3.0-generate-002";

const EDIT_MODEL =
  process.env.GOOGLE_IMAGE_EDIT_MODEL ?? "imagen-3.0-edit-001";

const SUPPORTED_ASPECT_RATIOS = new Set([
  "1:1",
  "3:4",
  "4:3",
  "9:16",
  "16:9",
]);

function sanitizeAspectRatio(ratio?: string) {
  if (!ratio) return undefined;
  return SUPPORTED_ASPECT_RATIOS.has(ratio) ? ratio : undefined;
}

function extractImagePayload(raw?: string) {
  if (!raw) return null;

  const dataUrlMatch = /^data:([^;]+);base64,([a-z0-9+/=]+)$/i.exec(raw);
  if (dataUrlMatch?.[2]) {
    return {
      data: dataUrlMatch[2],
      mimeType: dataUrlMatch[1],
    };
  }

  return {
    data: raw,
    mimeType: "image/png",
  };
}

export async function POST(request: NextRequest) {
  if (!process.env.GOOGLE_API_KEY) {
    return NextResponse.json(
      { error: "Server is not configured with a Google API key." },
      { status: 500 },
    );
  }

  let payload: GenerateRequest;

  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const prompt = payload.prompt?.trim();

  if (!prompt) {
    return NextResponse.json({ error: "Prompt is required." }, { status: 400 });
  }

  const client = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

  try {
    const aspectRatio = sanitizeAspectRatio(payload.aspectRatio);
    const configBase = {
      numberOfImages: 1,
      includeRaiReason: true,
      includeSafetyAttributes: true,
      negativePrompt: payload.negativePrompt?.trim() || undefined,
      aspectRatio,
    };

    if (payload.baseImage) {
      const parsed = extractImagePayload(payload.baseImage);

      if (!parsed?.data) {
        return NextResponse.json(
          { error: "Invalid base image provided." },
          { status: 400 },
        );
      }

      const reference = new RawReferenceImage();
      reference.referenceImage = {
        imageBytes: parsed.data,
        mimeType: parsed.mimeType,
      };

      const response = await client.models.editImage({
        model: EDIT_MODEL,
        prompt,
        referenceImages: [reference],
        config: configBase,
      });

      const generated = response.generatedImages?.[0]?.image;

      if (!generated?.imageBytes) {
        return NextResponse.json(
          { error: "No image returned from editing request." },
          { status: 502 },
        );
      }

      return NextResponse.json({
        image: `data:${generated.mimeType ?? "image/png"};base64,${generated.imageBytes}`,
        enhancedPrompt: response.generatedImages?.[0]?.enhancedPrompt ?? null,
        safety: response.generatedImages?.[0]?.safetyAttributes ?? null,
        mode: "edit",
      });
    }

    const response = await client.models.generateImages({
      model: GENERATE_MODEL,
      prompt,
      config: configBase,
    });

    const generated = response.generatedImages?.[0]?.image;

    if (!generated?.imageBytes) {
      return NextResponse.json(
        { error: "No image returned from generation request." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      image: `data:${generated.mimeType ?? "image/png"};base64,${generated.imageBytes}`,
      enhancedPrompt: response.generatedImages?.[0]?.enhancedPrompt ?? null,
      safety: response.generatedImages?.[0]?.safetyAttributes ?? null,
      mode: "generate",
    });
  } catch (error) {
    console.error("Image generation failed", error);
    return NextResponse.json(
      { error: "Image generation failed. Check server logs for details." },
      { status: 500 },
    );
  }
}
