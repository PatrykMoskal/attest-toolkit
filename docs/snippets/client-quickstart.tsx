import AttestClient from "@attest-toolkit/native";

// Call once at app start.
export async function setupAttest() {
  await AttestClient.configure({
    baseUrl: "https://api.example.com",
    mode: "real",
    // Replace with your Google Cloud project number. Android real mode requires it.
    androidCloudProjectNumber: "123456789012",
  });
  await AttestClient.attest();
}

export async function transfer(amount: number) {
  const res = await AttestClient.attestFetch("https://api.example.com/transfer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount }),
  });
  return res.json();
}
