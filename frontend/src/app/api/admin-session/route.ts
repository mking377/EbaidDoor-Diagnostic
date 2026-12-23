import { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "ebaiddor_admin_session";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const token = body?.access_token;
    const expiresIn = Number(body?.expires_in);

    if (typeof token !== "string" || !token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      return NextResponse.json({ detail: "بيانات الجلسة غير صحيحة." }, { status: 400 });
    }

    const backend = process.env.BACKEND_URL;
    if (!backend) {
      return NextResponse.json({ detail: "إعداد الخادم غير مكتمل." }, { status: 500 });
    }

    const check = await fetch(
      `${backend}/products/admin/all?limit=1`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!check.ok) {
      const response = NextResponse.json(
        { detail: "الحساب لا يمتلك صلاحية المدير." },
        { status: check.status === 403 ? 403 : 401 },
      );
      response.cookies.set(COOKIE_NAME, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/admin",
        maxAge: 0,
      });
      return response;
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
    return NextResponse.json({ detail: "تعذر إنشاء جلسة المدير." }, { status: 500 });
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
