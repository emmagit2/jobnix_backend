 import "dotenv/config";
import { processExternalJobWithAI } from "./services/externalJobAI.service.js";

const result = await processExternalJobWithAI(`
Driver needed at Acme Logistics, Ikeja, Lagos. Full-time.
Salary: NGN 150,000 monthly. Requirements: valid driver's licence,
3 years experience. Apply at https://example.com/apply
`);

console.log(result);