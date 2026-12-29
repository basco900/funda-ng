import { createClient } from "@/lib/supabase/server";
import { ProviderRequestError } from "@/lib/test-engine/utils";
import { verifyCustomer } from "@/lib/test-engine/verify-customer";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });

  try {
    const body = await request.json();
    const profileCode = String(body.profileCode || "").trim();
    const examType = String(body.examType || "utme").trim();

    if (!/^\d{10}$/.test(profileCode)) {
      return Response.json({ error: "JAMB Profile Code must be exactly 10 digits." }, { status: 400 });
    }

    const customer = await verifyCustomer({ service: "education", provider: "jamb", number: profileCode, type: examType });
    return Response.json(
      { valid: true, candidateName: customer.name, profileCode, examType },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ProviderRequestError) {
      return Response.json({ valid: false, error: error.message }, { status: error.definitive ? 422 : 503 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Profile code verification failed." },
      { status: 500 }
    );
  }
}

