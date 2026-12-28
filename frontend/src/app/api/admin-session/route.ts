import { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "ebaiddor_admin_session";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const token = body?.access_token;
    const expiresIn = Number(body?.expires_in);

    if (
      typeof token !== "string" ||
      !token.trim() ||
      !Number.isFinite(expiresIn) ||
      expiresIn <= 0
    ) {
      return NextResponse.json(
        { detail: "بيانات الجلسة غير صحيحة." },
        { status: 400 },
      );
    }

    const response = NextResponse.json({ ok: true });

    response.cookies.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/admin",
      maxAge: Math.max(1, Math.min(Math.floor(expiresIn), 86400)),
    });

    return response;
  } catch {
    return NextResponse.json(
      { detail: "تعذر إنشاء جلسة المدير." },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });

  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/admin",
    maxAge: 0,
  });

  return response;
}
