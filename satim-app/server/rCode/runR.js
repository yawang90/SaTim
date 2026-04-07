import { spawn } from "node:child_process";

export const runRScript = async (inputData) => {
    return new Promise((resolve, reject) => {
        const r = spawn("Rscript", ["graph_plot.R"]);

        r.stdin.write(JSON.stringify(inputData));
        r.stdin.end();

        let output = "";
        let error = "";

        r.stdout.on("data", (chunk) => (output += chunk));
        r.stderr.on("data", (chunk) => (error += chunk));

        r.on("close", (code) => {
            if (code === 0) {
                try {
                    const parsed = JSON.parse(output);
                    resolve(parsed);
                } catch (err) {
                    reject(new Error("Failed to parse R output: " + err));
                }
            } else {
                reject(new Error(error || `R exited with code ${code}`));
            }
        });
    });
};