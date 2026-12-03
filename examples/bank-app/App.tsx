import React, { useCallback, useState } from "react";
import {
  Button,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import AttestClient from "attest-native";

const BASE_URL = process.env.BANK_API_URL ?? "http://localhost:3001";

export default function App() {
  const [amount, setAmount] = useState("10");
  const [log, setLog] = useState<string>("");
  const [verdictJson, setVerdictJson] = useState<string>("");

  const setup = useCallback(async () => {
    await AttestClient.configure({
      baseUrl: BASE_URL,
      mode: "mock",
      androidCloudProjectNumber: "0",
    });
    await AttestClient.attest();
    setLog((l) => l + "\nConfigured and attested.");
  }, []);

  const transfer = useCallback(async () => {
    const body = JSON.stringify({ amount: Number(amount) });
    const headers = await AttestClient.signRequest({
      method: "POST",
      path: "/transfer",
      body,
    });
    const res = await fetch(`${BASE_URL}/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body,
    });
    const json = await res.json();
    setVerdictJson(JSON.stringify(json.verdict ?? json, null, 2));
    setLog(
      (l) =>
        l +
        `\nTransfer status ${res.status}: policy=${json.policyAction ?? json.error}`,
    );
  }, [amount]);

  return (
    <SafeAreaView style={styles.root}>
      <Text style={styles.title}>Fake Bank (Attest Demo)</Text>
      <TextInput
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        keyboardType="numeric"
        placeholder="Amount"
      />
      <View style={styles.row}>
        <Button title="Setup attest" onPress={setup} />
        <Button title="Send transfer" onPress={transfer} />
      </View>
      <Text style={styles.section}>Verdict debug panel</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{verdictJson || "No verdict yet"}</Text>
      </ScrollView>
      <Text style={styles.section}>Event log</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{log}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 16, gap: 8 },
  title: { fontSize: 22, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    padding: 12,
  },
  row: { flexDirection: "row", justifyContent: "space-around" },
  section: { fontWeight: "600", marginTop: 8 },
  panel: {
    flex: 1,
    backgroundColor: "#f4f4f4",
    borderRadius: 8,
    padding: 8,
  },
  mono: { fontFamily: "Menlo", fontSize: 12 },
});
