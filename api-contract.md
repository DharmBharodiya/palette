POST /api/extract
Request: multipart/form-data, field "image" (JPG/PNG, max 5MB)

Success 200:
{ "colors": ["#F4A7B9", "#A7C7E7", "#C1E1C1", "#FDFD96", "#CBAACB"] }

Error 400:
{ "error": "Only JPG/PNG under 5MB allowed" }

POST /api/export
Request JSON: { "colors": ["#F4A7B9", ...5 colors] }
Success 200: image/png, 1000×200, 5 swatches side by side, whole image with a 10px white border
Error 400: { "error": "Need exactly 5 hex colors" }
