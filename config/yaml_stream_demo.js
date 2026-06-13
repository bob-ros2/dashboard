// Helper script to output a yaml-format stream with delays
const chunks = [
  "data: -Forschern macht\n---",
  "data: ' Anthrop'\n---",
  "data: ic die\n---",
  "data: ' **'\n---",
  "data: versteckten Schutz\n---",
  "data: mechanismen** von\n---",
  "data: ' Claude'\n---",
  "data: ' F'\n---"
];

let index = 0;
function sendNext() {
  if (index < chunks.length) {
    process.stdout.write(chunks[index] + "\n");
    index++;
    setTimeout(sendNext, 800);
  } else {
    // Exit cleanly
    process.exit(0);
  }
}

sendNext();
