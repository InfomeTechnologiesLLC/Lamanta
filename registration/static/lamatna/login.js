$('#sideArt').innerHTML = shapes(true);
$$('#sideArt [fill="#000"]').forEach(e => e.setAttribute('fill', '#fff'));
place($('#sideArt'), MOSAIC[3], 0, 0, 1);
if (!calm) { let i = 3; setInterval(() => place($('#sideArt'), MOSAIC[i = (i + 1) % 4], 0, 0, 1), 6000); }
