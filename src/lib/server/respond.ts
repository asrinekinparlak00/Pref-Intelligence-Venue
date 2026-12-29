import "server-only";
import { NextResponse } from "next/server";
import { FinKitError } from "../finkit/errors";
import { FinKitValidationError } from "../finkit/schemas";
import { EnumError } from "../finkit/enums";

export function errorResponse(e: unknown) {
  if (e instanceof FinKitValidationError)
    return NextResponse.json({ error: "local_validation", kind: "bad_request", userMessage: e.message, issues: e.issues }, { status: 400 });
  if (e instanceof EnumError)
    return NextResponse.json({ error: "invalid_enum", kind: "bad_request", userMessage: e.message, allowed: e.allowed }, { status: 400 });
  if (e instanceof FinKitError)
    return NextResponse.json({ error: e.message, kind: e.kind, userMessage: e.userMessage, body: e.body }, { status: e.status || 502 });
  return NextResponse.json({ error: String(e), kind: "server_error", userMessage: String(e) }, { status: 500 });
}
