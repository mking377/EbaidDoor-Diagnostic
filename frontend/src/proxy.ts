import { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "ebaiddor_admin_session";

export async function proxy(request: NextRequest) {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  const backend = process.env.BACKEND_URL;

  if (!token || !backend) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  try {
    const check = await fetch(`${backend}/products/admin/all?limit=1`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (check.ok) {
      return NextResponse.next();
    }

    if (check.status !== 401 && check.status !== 403) {
      return NextResponse.next();
    }
  } catch {
    return NextResponse.next();
  }

  const response = NextResponse.redirect(new URL("/", request.url));

  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/admin",
    maxAge: 0,
  });

  return response;
}

export const config = {
  matcher: ["/admin", "/admin/:path*"],
};
