import { env } from "cloudflare:workers";

type Room = {
  code: string;
  host_token: string;
  guest_token: string | null;
  offer: string | null;
  answer: string | null;
  created_at: number;
};

function randomCode() {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] % 10000;
  return String(value).padStart(4, "0");
}

function response(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  if (!env.DB) return response("Oda servisi hazır değil.", 503);

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return response("Geçersiz istek.", 400);
  }

  const action = String(payload.action ?? "");
  const code = String(payload.code ?? "").toUpperCase();
  const token = String(payload.token ?? "");
  const now = Date.now();

  try {
    if (action === "create") {
      const mode=payload.mode==="teams"?"teams":payload.mode==="coop"?"coop":"duel";
      const slots=JSON.stringify({mode,seats:Array(mode==="teams"?3:1).fill(null)});
      await env.DB.prepare("DELETE FROM rooms WHERE created_at < ?")
        .bind(now - 1000 * 60 * 60 * 4)
        .run();
      for (let attempt = 0; attempt < 16; attempt++) {
        const newCode = randomCode();
        const hostToken = crypto.randomUUID();
        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO rooms (code, host_token, created_at, guest_token) VALUES (?, ?, ?, ?)",
        )
          .bind(newCode, hostToken, now, slots)
          .run();
        if (result.meta.changes === 1) {
          return Response.json({ code: newCode, token: hostToken, role: "host", mode, seat:0 });
        }
      }
      return response("Oda oluşturulamadı. Tekrar dene.", 503);
    }

    // Keep existing invitations working until their four-hour expiry.
    if (!/^(?:[0-9]{4}|[A-HJ-NP-Z2-9]{8})$/.test(code)) return response("Oda kodu geçersiz.", 400);
    const room = await env.DB.prepare("SELECT * FROM rooms WHERE code = ?")
      .bind(code)
      .first<Room>();
    if (!room || room.created_at < now - 1000 * 60 * 60 * 4) {
      return response("Oda bulunamadı veya süresi doldu.", 404);
    }

    // Use the existing nullable TEXT field as a versioned seat ledger. Each
    // write compares the prior snapshot so concurrent guests cannot collide.
    if(room.guest_token?.startsWith("{")){
      type Seat={token:string;offer?:string;answer?:string};
      let snapshot=room.guest_token;
      for(let attempt=0;attempt<8;attempt++){
        const {mode,seats}=JSON.parse(snapshot) as {mode:string;seats:(Seat|null)[]};
        const host=token===room.host_token;
        const index=seats.findIndex(s=>s?.token===token);
        let result:Record<string,unknown>={ok:true};
        if(action==="join"){
          if(index>=0)return Response.json({code,token,role:"guest",mode,seat:index+1});
          const free=seats.indexOf(null);
          if(free<0)return response("Oda dolu.",409);
          const id=crypto.randomUUID();
          seats[free]={token:id};
          result={code,token:id,role:"guest",mode,seat:free+1};
        }else{
          const slot=host?Number(payload.seat??1)-1:index;
          if(!Number.isInteger(slot)||slot<0||slot>=seats.length)return response("Geçersiz koltuk.",403);
          const entry=seats[slot];
          if(action==="poll")return Response.json({joined:!!entry,offer:entry?.offer,answer:entry?.answer});
          const sdp=String(payload.sdp??"");
          if(!entry||sdp.length<20||sdp.length>24000)return response("Geçersiz bağlantı.",400);
          if(action==="offer"&&host){entry.offer=sdp;delete entry.answer}
          else if(action==="answer"&&!host)entry.answer=sdp;
          else return response("İzin yok.",403);
        }
        const update=await env.DB.prepare("UPDATE rooms SET guest_token = ? WHERE code = ? AND guest_token = ?")
          .bind(JSON.stringify({mode,seats}),code,snapshot).run();
        if(update.meta.changes===1)return Response.json(result);
        const fresh=await env.DB.prepare("SELECT guest_token FROM rooms WHERE code = ?").bind(code).first<Room>();
        if(!fresh?.guest_token)break;
        snapshot=fresh.guest_token;
      }
      return response("Oda değişti, tekrar dene.",409);
    }

    if (action === "join") {
      if (token && token === room.guest_token) {
        return Response.json({ code, token, role: "guest" });
      }
      if (room.guest_token) return response("Bu oda dolu.", 409);
      const guestToken = crypto.randomUUID();
      const result = await env.DB.prepare(
        "UPDATE rooms SET guest_token = ? WHERE code = ? AND guest_token IS NULL",
      )
        .bind(guestToken, code)
        .run();
      if (result.meta.changes !== 1) return response("Bu oda dolu.", 409);
      return Response.json({ code, token: guestToken, role: "guest" });
    }

    const role = token === room.host_token ? "host" : token === room.guest_token ? "guest" : null;
    if (!role) return response("Oda yetkisi bulunamadı.", 403);

    if (action === "poll") {
      return Response.json({
        joined: Boolean(room.guest_token),
        offer: room.offer,
        answer: room.answer,
      });
    }

    if (action === "offer" && role === "host") {
      const sdp = String(payload.sdp ?? "");
      if (sdp.length < 20 || sdp.length > 24000) return response("Bağlantı verisi geçersiz.", 400);
      await env.DB.prepare("UPDATE rooms SET offer = ?, answer = NULL WHERE code = ?")
        .bind(sdp, code)
        .run();
      return Response.json({ ok: true });
    }

    if (action === "answer" && role === "guest") {
      const sdp = String(payload.sdp ?? "");
      if (sdp.length < 20 || sdp.length > 24000) return response("Bağlantı verisi geçersiz.", 400);
      await env.DB.prepare("UPDATE rooms SET answer = ? WHERE code = ?")
        .bind(sdp, code)
        .run();
      return Response.json({ ok: true });
    }

    return response("Bilinmeyen işlem.", 400);
  } catch (error) {
    console.error("room API", error);
    return response("Oda bağlantısında bir hata oluştu.", 500);
  }
}
