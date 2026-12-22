import json
import os
import spaces
import gradio as gr
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_ID = os.getenv("HF_MODEL_ID", "Qwen/Qwen2.5-0.5B-Instruct")

tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_ID,
    torch_dtype=torch.float16,
    trust_remote_code=False,
    use_safetensors=True,
)
model.eval()


@spaces.GPU(duration=60)
def infer_json(system_prompt: str, user_prompt: str) -> str:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)

    sys_p = str(system_prompt or "").strip()[:4000]
    usr_p = str(user_prompt or "").strip()[:8000] or "Provide a brief operational status note."

    messages = []
    if sys_p:
        messages.append({"role": "system", "content": sys_p})
    messages.append({"role": "user", "content": usr_p})

    prompt_text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer(
        [prompt_text],
        return_tensors="pt",
        truncation=True,
        max_length=2048,
    ).to(device)
    input_tokens = int(inputs["input_ids"].shape[1])

    with torch.no_grad():
        generated_ids = model.generate(
            **inputs,
            max_new_tokens=220,
            do_sample=False,
        )

    out_ids = generated_ids[0][input_tokens:]
    output_tokens = int(len(out_ids))
    text = tokenizer.decode(out_ids, skip_special_tokens=True).strip()

    return json.dumps({
        "text": text,
        "model": MODEL_ID,
        "device": device,
        "usage": {
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
        },
    })


with gr.Blocks(title="Allo Innoware — Hugging Face Inference") as demo:
    gr.Markdown(f"## Allo Innoware Optional Inference (`{MODEL_ID}`)")
    sys_box = gr.Textbox(
        label="System Instruction",
        value='Respond ONLY with a valid JSON object containing "summary", "observed_facts", "patterns_or_risks", "recommendations", "referenced_ids", and "advisory_only": true.',
    )
    usr_box = gr.Textbox(label="Operational Prompt", lines=4, placeholder="Summarize pending operational cycles...")
    run_btn = gr.Button("Run Inference")
    out_box = gr.Code(label="JSON Response", language="json")
    run_btn.click(fn=infer_json, inputs=[sys_box, usr_box], outputs=[out_box], api_name="predict")

if __name__ == "__main__":
    host = os.getenv("GRADIO_SERVER_NAME", "0.0.0.0")
    demo.launch(server_name=host, server_port=int(os.getenv("PORT", "7860")))
