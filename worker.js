export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: corsHeaders });
    }

    try {
      const apiKey = env.TRIPO_API_KEY;
      if (!apiKey) {
        return Response.json({ error: "TRIPO_API_KEY não configurada" }, { status: 500, headers: corsHeaders });
      }

      const formData = await request.formData();
      const file = formData.get("file");
      if (!file) {
        return Response.json({ error: "Imagem em falta" }, { status: 400, headers: corsHeaders });
      }

      // 1) Upload da imagem no Tripo
      const upForm = new FormData();
      upForm.append("file", file, file.name || "input.png");

      const upRes = await fetch("https://api.tripo3d.ai/v2/openapi/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: upForm
      });
      const upJson = await upRes.json();
      const imageToken = upJson?.data?.image_token || upJson?.data?.file_token;
      if (!upRes.ok || !imageToken) {
        return Response.json({ error: "Falha no upload Tripo", details: upJson }, { status: 502, headers: corsHeaders });
      }

      // 2) Cria tarefa Image -> Model (com texturas e PBR)
      const ext = file.type?.includes("jpeg") ? "jpg" : file.type?.includes("webp") ? "webp" : "png";
      const taskRes = await fetch("https://api.tripo3d.ai/v2/openapi/task", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          type: "image_to_model",
          texture: true,
          pbr: true,
          file: { type: ext, file_token: imageToken }
        })
      });
      const taskJson = await taskRes.json();
      const taskId = taskJson?.data?.task_id;
      if (!taskRes.ok || !taskId) {
        return Response.json({ error: "Falha ao criar task", details: taskJson }, { status: 502, headers: corsHeaders });
      }

      // 3) Polling até concluir (até ~3 minutos)
      let glbUrl = "";
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const stRes = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${taskId}`, {
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const stJson = await stRes.json();
        const data = stJson?.data || {};
        const status = data.status;
        const output = data.output || {};

        if (status === "success") {
          glbUrl =
            output.pbr_model ||
            output.model ||
            output.base_model ||
            output.glb ||
            data.result?.pbr_model?.url ||
            data.result?.model?.url ||
            "";
          break;
        }
        if (status === "failed" || status === "cancelled") {
          return Response.json({ error: "Task falhou", status, details: data }, { status: 502, headers: corsHeaders });
        }
      }

      if (!glbUrl) {
        return Response.json({ error: "Timeout à espera do GLB", taskId }, { status: 504, headers: corsHeaders });
      }

      return Response.json({ glbUrl, taskId }, { headers: corsHeaders });
    } catch (err) {
      return Response.json({ error: String(err) }, { status: 500, headers: corsHeaders });
    }
  }
};
