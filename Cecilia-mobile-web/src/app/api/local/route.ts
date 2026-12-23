// Private development transport, absent in production builds.
export async function POST(request: Request) {
  if (
    process.env.NODE_ENV !== "development" ||
    !process.env.MAYFLY_DEV_KEY ||
    request.headers.get("origin") !== process.env.MAYFLY_DEV_SITE ||
    request.headers.get("content-type") !== "application/json"
  ) {
    return new Response(null, { status: 404 });
  }
  if (Number(request.headers.get("content-length")) > 18 * 1024 * 1024) {
    return Response.json({ error: "File too large." }, { status: 413 });
  }
  const result = await fetch(
    "http://127.0.0.1:" + process.env.MAYFLY_DEV_PORT,
    {
      method: "POST",
      headers: {
        "x-mayfly": process.env.MAYFLY_DEV_KEY,
        authorization: request.headers.get("authorization") ?? "",
      },
      body: await request.arrayBuffer(),
      cache: "no-store",
    },
  );
  return new Response(result.body, {
    status: result.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
