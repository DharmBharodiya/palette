POST /api/extract
Request: multipart/form-data, field "image" (JPG/PNG, max 5MB)

Success 200:
{ "colors": ["#F4A7B9", "#A7C7E7", "#C1E1C1", "#FDFD96", "#CBAACB"] }

Error 400:
{ "error": "Only JPG/PNG under 5MB allowed" }
