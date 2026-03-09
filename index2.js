require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { MongoClient, ObjectId } = require("mongodb");

const MONGO_URL = process.env.MONGO_URL;
const COMPANY_FILE = "./companies.csv";

const mongoClient = new MongoClient(MONGO_URL);

function readCompanyIds() {

  const content = fs.readFileSync(COMPANY_FILE, "utf8");

  const lines = content
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);

  // remove header if exists
  if (lines[0].toLowerCase().includes("company")) {
    lines.shift();
  }

  return lines;
}

async function getClosedJobs(companyIds) {

  const db = mongoClient.db("db-job-portal");

  const jobs = await db.collection("jobs")
    .find({
      companyId: { $in: companyIds.map(id => new ObjectId(id)) },
      status: "closed"
    })
    .project({ _id: 1 })
    .toArray();

  return jobs.map(job => job._id.toString());
}

function writeESQuery(jobIds) {

  const outputDir = "./output";

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir);
  }

  const body = `POST /jobs/_update_by_query
{
  "script": {
    "source": "ctx._source.status = 'closed'",
    "lang": "painless"
  },
  "query": {
    "ids": {
      "values": ${JSON.stringify(jobIds, null, 8)}
    }
  }
}
`;

  fs.writeFileSync(
    path.join(outputDir, "update_closed_jobs.es"),
    body
  );
}

async function run() {

  await mongoClient.connect();

  const companyIds = readCompanyIds();

  console.log("Total companies:", companyIds.length);

  const jobIds = await getClosedJobs(companyIds);

  console.log("Total closed jobs:", jobIds.length);

  writeESQuery(jobIds);

  console.log("File written to ./output/update_closed_jobs.es");

  await mongoClient.close();
}

run();
