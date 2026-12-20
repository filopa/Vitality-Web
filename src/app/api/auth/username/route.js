import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import { checkUsername } from "@/lib/server/username";

export async function POST(request) {
  try {
    const rateLimit = await checkRateLimit({
      bucket: "username-check",
      identifier: getClientIp(request),
      limit: 30,
      windowMs: 60 * 1000,
    });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { success: false, message: "Too many checks. Please wait a moment." },
        { status: 429 },
      );
    }

    const body = await request.json();
    const username = body.username;

    const result = await checkUsername({
      username,
      name: body.name,
      birthDate: body.birthDate,
    });

    return NextResponse.json(result, {
      status: result.success ? 200 : 400,
    });
  } catch (error) {
    console.error("Username check error:", error);

    return NextResponse.json(
      { success: false, message: "Something went wrong." },
      { status: 500 },
    );
  }
}
