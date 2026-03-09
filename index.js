require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { MongoClient, ObjectId } = require("mongodb");
const { Client } = require("@elastic/elasticsearch");

const MONGO_URL = process.env.MONGO_URL;
const ES_INDEX = "jobs";

const companyIds = [
"624bc9c6c1e6b6001248b8a7",
"62835f4849476f0015ebdf5b",
"628de485a39fae00123885bf"
];

const mongoClient = new MongoClient(MONGO_URL);
const esClient = new Client({
  node: process.env.ES_NODE,
  auth: {
    username: process.env.ES_USER,
    password: process.env.ES_PASS
  },
  sniffOnStart: false,
  sniffInterval: false,
  sniffOnConnectionFault: false
});


async function getMongoJobs(companyId) {

  const db = mongoClient.db("db-job-portal");

  const jobs = await db.collection("jobs")
    .find({ companyId: new ObjectId(companyId) })
    .project({ _id: 1, status: 1 })
    .toArray();

  const map = {};

  jobs.forEach(job => {
    map[job._id.toString()] = job.status;
  });

  return map;
}

async function getESJobs(companyId) {

  const response = await esClient.search({
    index: ES_INDEX,
    size: 10000,
    query: {
      term: {
        companyId: companyId
      }
    }
  });

  const map = {};

  response.hits.hits.forEach(hit => {
    map[hit._id] = hit._source.status;
  });

  return map;
}

function writeFile(name, data) {

  const outputDir = "./output";

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir);
  }

  fs.writeFileSync(
    path.join(outputDir, name),
    JSON.stringify(data, null, 2)
  );
}

async function run() {

  await mongoClient.connect();

  const result = {
    not_closed: [],
    status_mismatch: [],
    missing_in_es: []
  };

  for (const companyId of companyIds) {

    console.log("Checking company:", companyId);

    const mongoJobs = await getMongoJobs(companyId);
    const esJobs = await getESJobs(companyId);

    for (const jobId in mongoJobs) {

      const mongoStatus = mongoJobs[jobId];
      const esStatus = esJobs[jobId];

      if (!esStatus) {

        result.missing_in_es.push({
          jobId,
          mongoStatus
        });

        continue;
      }

      if (mongoStatus === "closed" && esStatus !== "closed") {

        result.not_closed.push({
          jobId,
          mongoStatus,
          esStatus
        });

        continue;
      }

      if (mongoStatus !== esStatus) {

        result.status_mismatch.push({
          jobId,
          mongoStatus,
          esStatus
        });

      }
    }
  }

  console.log("\n=== SUMMARY ===");

  console.log("Not Closed:", result.not_closed.length);
  console.log("Status Mismatch:", result.status_mismatch.length);
  console.log("Missing in ES:", result.missing_in_es.length);

  writeFile("not_closed.json", result.not_closed);
  writeFile("status_mismatch.json", result.status_mismatch);
  writeFile("missing_in_es.json", result.missing_in_es);

  console.log("\nFiles written to /output folder");

  await mongoClient.close();
}

run();
