 
import "dotenv/config";
import { scrapeHotNigerianJobs } from "./services/scrapers/hotNigerianJobs.js";

try {
  console.log("Starting HotNigerianJobs scraper...");

  const result = await scrapeHotNigerianJobs();

  console.log("Scraping completed:");
  console.log(result);
} catch (error) {
  console.error("Scraper failed:", error.message);
}
