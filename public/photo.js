const id = window.location.pathname.split('/').pop();
if (/^[a-f0-9]{32}$/.test(id)) {
  document.getElementById('photo').src = `/photos/${id}.jpg?preview=1`;
  const download = document.getElementById('download');
  download.href = `/photos/${id}.jpg?download=1`;
  download.download = `bodega-${id}.jpg`;
}
